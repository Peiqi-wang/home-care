/* 護理師端｜儲存一個照護項目
 *
 * saveSingleItem(itemKey)：每張卡片按「儲存」都會呼叫這支。
 * 先檢查有沒有填（沒填就不存），再把表單內容寫進該小時的紀錄、蓋上執行時間和執行人員，
 * 最後更新摘要、時間軸、歷史紀錄。登入時，js/shared/cloud-sync.js 會把它同步到資料庫。
 */

function saveSingleItem(itemKey) {
  // 生命徵象：五項全部空白時不建立任何紀錄
  // 必須在 rec.isCompleted、execTime、operator、history 等任何資料變更之前就結束
  if (itemKey === "vitals") {
    const hasAnyVital = ["inputBPSys", "inputBPDia", "inputHR", "inputBT", "inputRR", "inputSPO2"]
      .some(id => String(document.getElementById(id).value || "").trim() !== "");
    if (!hasAnyVital) {
      showToast("請至少輸入一項生命徵象");
      return;
    }
  }

  // 水／牛奶：沒有輸入也沒有要求量時不建立任何紀錄（避免出現「已儲存但預覽沒有量」的空紀錄）
  // 與生命徵象一樣，必須在 rec.isCompleted、execTime、operator、history 等任何資料變更之前結束
  if (itemKey === "water" && resolveWaterSaveValue() === "") {
    showToast("此時段沒有規定水量，請先輸入實際水量");
    return;
  }
  if (itemKey === "milk" && resolveMilkSaveValue() === "") {
    showToast("此時段沒有規定牛奶量，請先輸入實際量");
    return;
  }

  // 按摩／處置按摩：沒勾部位不建立紀錄（同樣在任何資料變更之前結束）
  if (itemKey === "belly" && !document.querySelector('#bellyPartsBox input[type="checkbox"]:checked')) {
    showToast("請至少勾選一個按摩部位");
    return;
  }
  if (itemKey === "procMassage" && !document.querySelector('#procMassagePartsBox input[type="checkbox"]:checked')) {
    showToast("請至少勾選一個處置按摩部位");
    return;
  }

  // 執行護理師依「這筆紀錄的時間 activeHour」決定，不再使用全域班別
  const nurse = getNurseForHour(activeHour);
  const rec = CareMasterDB.hourlyRecords[activeHour];
  const wasCompleted = rec.isCompleted;
  rec.isCompleted = true;
  if (!wasCompleted) { renderTimeline(); renderHourJumpSelect(); }

  switch(itemKey) {
    case 'water': {
      // 沒有自行輸入時，直接以該時段的要求量記錄（培雅指定 > 常規）
      const val = resolveWaterSaveValue();
      const time = getRecordExecTime(activeHour, "waterExecTime");
      rec.water.actual = val;
      document.getElementById("inputActualWater").value = val;   // 畫面同步顯示實際被記錄的量
      // 未消化：勾選才記量與顏色（不納入 Intake／Output／Total）
      const udChecked = document.getElementById("chkWaterUndigested").checked;
      rec.water.undigested = {
        checked: udChecked,
        amount: udChecked ? document.getElementById("inputWaterUndigestedAmt").value : "",
        color: udChecked ? document.getElementById("inputWaterUndigestedColor").value : ""
      };
      stampRecordMeta(rec.water, time, nurse);
      syncWaterSameAsPlanUI(rec);
      updateWaterSummary(rec.water);
      showToast(`已儲存【水分攝取】${waterRecordText(rec.water)} (${time} ${nurse})`);
      break;
    }
    case 'milk': {
      // 沒有自行輸入時，直接以該時段的要求量（DM＋D+ 合計）記錄
      const val = resolveMilkSaveValue();
      const time = getRecordExecTime(activeHour, "milkExecTime");
      rec.milk.actual = val;                                     // 新的單一實際量（舊的 actualDM／actualLowRes 不刪除）
      document.getElementById("inputMilkActual").value = val;    // 畫面同步顯示實際被記錄的量
      const ppChecked = document.getElementById("chkMilkProtein").checked;
      const scoops = document.getElementById("inputMilkScoops").value;
      rec.milk.proteinPowder = { checked: ppChecked, scoops: ppChecked && hasVal(scoops) ? scoops : null };
      stampRecordMeta(rec.milk, time, nurse);
      syncMilkSameAsPlanUI(rec);
      updateMilkSummary(rec.milk);
      showToast(`已儲存【牛奶攝取】${milkRecordText(rec.milk)} (${time} ${nurse})`);
      break;
    }
    case 'iv': {
      // 公版只有「其他」：內容存 custom、輸液量存 ml，type 由兩者組成（不再有 PICC 固定選項）
      const custom = String(document.getElementById("inputIvCustom").value || "").trim();
      const ml = String(document.getElementById("inputIvML").value || "").trim();
      const time = getRecordExecTime(activeHour);
      const preset = document.getElementById("selectIvPreset").value || "其他";
      const startDate = document.getElementById("inputIvStart").value;
      const endDate = document.getElementById("inputIvEnd").value;
      rec.iv.custom = custom;
      rec.iv.ml = ml;
      rec.iv.preset = preset === "其他" ? "" : preset;
      rec.iv.startDate = startDate;
      rec.iv.endDate = endDate;
      const name = rec.iv.preset ? (custom ? `${rec.iv.preset}（${custom}）` : rec.iv.preset) : custom;
      const range = (startDate || endDate) ? `｜${startDate || "—"}～${endDate || "—"}` : "";
      rec.iv.type = (name ? (ml ? `${name} ${ml}ML` : name) : (ml ? `${ml}ML` : "")) + range;
      stampRecordMeta(rec.iv, time, nurse);
      document.getElementById("ivSummaryStatus").innerHTML = `<b class="text-walnut-900">已給藥：${escHtml(rec.iv.type)}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【IV 點滴】${rec.iv.type} (${time} ${nurse})`);
      break;
    }
    case 'meds': {
      // 同一次勾選的藥物／處置視為同一筆執行紀錄，共用一組執行時間與護理師
      const items = Array.from(document.querySelectorAll('#medsGrid input[type="checkbox"]'))
        .filter(cb => cb.checked)
        .map(cb => cb.dataset.medName);
      const time = getRecordExecTime(activeHour);
      rec.meds.items = items;
      rec.meds.note = (document.getElementById("inputMedsNote").value || "").trim();
      stampRecordMeta(rec.meds, time, nurse);
      document.getElementById("medsSummaryStatus").innerHTML = `<b class="text-walnut-900">已執行 ${escHtml(items.length)} 項</b>${escHtml(rec.meds.note ? `・備註：${rec.meds.note}` : "")} (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【${activeHour}:00 藥物處置】共 ${items.length} 項 (${time} ${nurse})`);
      break;
    }
    case 'sugar': {
      // 血糖：護理師只打兩個純數字，這裡自動組成「數值1/數值2」存檔，「/」不用手動輸入；
      // 兩格都空白就存空字串，只有一格有值時也照存（例如只量一次的情況）
      // 血糖改為單一數值，不再組成「數值1/數值2」
      const sugar = String(document.getElementById("inputSugar1").value || "").trim();
      const insulinRaw = document.getElementById("inputInsulin").value;
      // 護理師只要打數字（例如 2），這裡自動補上「U」存成「2U」，
      // 顯示／歷史紀錄／摘要都不用再改，跟原本存「2U」的格式相容
      const insulin = insulinRaw ? `${insulinRaw}U` : "";
      const time = getRecordExecTime(activeHour);
      rec.glucose.sugar = sugar;
      rec.glucose.insulin = insulin;
      stampRecordMeta(rec.glucose, time, nurse);
      document.getElementById("sugarSummaryStatus").innerHTML = `<b class="text-walnut-900">血糖: ${escHtml(sugar)} mg/dL ｜ 胰島素: ${escHtml(insulin)}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【血糖/胰島素】${sugar} / ${insulin} (${time} ${nurse})`);
      break;
    }
    case 'vitals': {
      // 五個生命徵象數值為同一筆紀錄，共用一組執行時間與護理師
      // BP：護理師只打收縮壓／舒張壓兩個純數字，這裡自動組成「收縮壓/舒張壓」存檔，
      // 「/」不用手動輸入；兩格都空白就存空字串，跟其他生命徵象欄位的空白處理一致
      const bpSys = document.getElementById("inputBPSys").value;
      const bpDia = document.getElementById("inputBPDia").value;
      const bp = (bpSys || bpDia) ? `${bpSys}/${bpDia}` : "";
      const hr = document.getElementById("inputHR").value;
      const bt = document.getElementById("inputBT").value;
      const rr = document.getElementById("inputRR").value;
      const spo2 = document.getElementById("inputSPO2").value;
      // 生命徵象改用卡片內「紀錄時間」欄位；五項仍共用同一組 execTime 與同一位護理師
      const time = getRecordExecTime(activeHour, "vitalsExecTime");
      rec.vitals.bp = bp; rec.vitals.hr = hr; rec.vitals.bt = bt;
      rec.vitals.rr = rr; rec.vitals.spo2 = spo2;
      stampRecordMeta(rec.vitals, time, nurse);
      document.getElementById("vitalsSummaryStatus").innerHTML = `<b class="text-walnut-900">BP ${escHtml(bp)}, HR ${escHtml(hr)}, BT ${escHtml(bt)}°C, RR ${escHtml(rr)}, SpO₂ ${escHtml(spo2)}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【生命徵象】BP:${bp} BT:${bt}°C (${time} ${nurse})`);
      break;
    }
    case 'urine': {
      // 尿量／顏色／沉澱物／其他為同一筆排尿紀錄
      const amount = document.getElementById("inputUrineAmt").value;
      const color = document.getElementById("selectUrineColor").value;
      const sediment = document.getElementById("selectUrineSed").value;
      const custom = document.getElementById("inputUrineCustom").value;
      // 尿量與時間同屬一筆紀錄，時間以護理師輸入的排尿時間為準
      const time = getRecordExecTime(activeHour, "inputUrineTime");
      rec.urine.amount = amount; rec.urine.color = color;
      rec.urine.sediment = sediment; rec.urine.custom = custom;
      stampRecordMeta(rec.urine, time, nurse);
      document.getElementById("urineSummaryStatus").innerHTML = `<b class="text-walnut-900">排尿: ${escHtml(amount)} c.c. (${escHtml(color || '未選')}／沉澱 ${escHtml(sediment || '未選')})${escHtml(custom ? '／' + custom : '')}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【排尿紀錄】${amount} c.c. (${time} ${nurse})`);
      break;
    }
    case 'stool': {
      // 便量＋時間／性質／排氣量／其他為同一筆排便紀錄
      const amount = document.getElementById("inputStoolAmt").value;
      const nature = document.getElementById("selectStoolNat").value;
      const gas = document.getElementById("selectStoolGas").value;
      const custom = document.getElementById("inputStoolCustom").value;
      // 便量與時間同屬一筆紀錄，時間以護理師輸入的排便時間為準
      const time = getRecordExecTime(activeHour, "inputStoolTime");
      rec.stool.abdominalMassage = document.getElementById("chkStoolMassage").checked;
      const analChecked = document.getElementById("chkStoolAnal").checked;
      rec.stool.anal = { checked: analChecked, amount: analChecked ? document.getElementById("inputStoolAnalAmt").value : "" };
      rec.stool.amount = amount; rec.stool.nature = nature;
      rec.stool.gas = gas; rec.stool.custom = custom;
      stampRecordMeta(rec.stool, time, nurse);
      document.getElementById("stoolSummaryStatus").innerHTML = `<b class="text-walnut-900">排便: ${escHtml(amount || '—')} (性質 ${escHtml(nature || '未選')}／排氣 ${escHtml(gas || '未選')})${escHtml(custom ? '／' + custom : '')}${escHtml(stoolMassageText(rec.stool))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【排便紀錄】${amount} (${time} ${nurse})`);
      break;
    }
    case 'drain': {
      const amount = document.getElementById("inputDrainVal").value;
      // 同上：「性狀/顏色」欄位已經拿掉了，用存在檢查保護，沒有這格就沿用原本存的值
      const natureEl = document.getElementById("inputDrainNature");
      const nature = natureEl ? natureEl.value : rec.drainage.nature;
      const time = getRecordExecTime(activeHour, "inputDrainTime");
      rec.drainage.amount = amount;
      if (nature) rec.drainage.nature = nature;
      // 胃液引流／PTCD：勾選才記顏色與量；未勾選一律清空，避免殘留上次的值
      const gChecked = document.getElementById("chkDrainGastric").checked;
      const pChecked = document.getElementById("chkDrainPtcd").checked;
      rec.drainage.gastric = {
        checked: gChecked,
        color: gChecked ? document.getElementById("inputDrainGastricColor").value : "",
        amount: gChecked ? document.getElementById("inputDrainGastricAmt").value : ""
      };
      rec.drainage.ptcd = {
        checked: pChecked,
        color: pChecked ? document.getElementById("inputDrainPtcdColor").value : "",
        amount: pChecked ? document.getElementById("inputDrainPtcdAmt").value : ""
      };
      stampRecordMeta(rec.drainage, time, nurse);
      document.getElementById("drainSummaryStatus").innerHTML = `<b class="text-walnut-900">${escHtml(drainRecordText(rec.drainage))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      renderMonthlyTable();   // 引流紀錄變動後，月表的引流欄同步反映最新實際資料
      showToast(`已儲存【引流紀錄】${drainRecordText(rec.drainage)} (${time} ${nurse})`);
      break;
    }
    case 'turn': {
      const active = document.querySelector('.turn-pos-btn.bg-honey-600');
      const position = active ? active.dataset.pos : rec.turn.position;
      const time = getRecordExecTime(activeHour, "inputTurnTime");
      rec.turn.position = position;
      stampRecordMeta(rec.turn, time, nurse);
      document.getElementById("turnSummaryStatus").innerHTML = `<b class="text-walnut-900">翻身姿勢：${escHtml(position)}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【翻身紀錄】${position} (${time} ${nurse})`);
      break;
    }
    case 'clean': {
      // 一次勾選的多個清潔項目為同一筆紀錄，共用一組執行時間與護理師
      const items = checkedValues('#cleanCheckboxes input[type="checkbox"]');
      const time = getRecordExecTime(activeHour);
      rec.clean.items = items;
      stampRecordMeta(rec.clean, time, nurse);
      document.getElementById("cleanSummaryStatus").innerHTML =
        `<b class="text-walnut-900">${escHtml(items.length ? items.join('、') : '未勾選項目')}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【身體清潔】共 ${items.length} 項 (${time} ${nurse})`);
      break;
    }
    case 'wounds': {
      // 這次換藥視為一筆紀錄：更新各傷口使用的藥膏（可複選），並往歷史陣列新增一筆（不覆蓋舊紀錄）
      // 換藥時間以護理師在卡片中選擇的「本次換藥時間」為準
      const time = getRecordExecTime(activeHour, "woundExecTime");
      const date = getTodayDateStr();
      const applied = [];
      // 只處理目前顯示中且未癒合的傷口；已癒合的不再新增塗藥紀錄
      getVisibleWounds().filter(w => w.status !== "已癒合").forEach(w => {
        const checked = Array.from(document.querySelectorAll(`[data-wound-ointments="${w.id}"] input[type="checkbox"]:checked`)).map(cb => cb.value);
        w.ointments = checked;
        if (!Array.isArray(w.history)) w.history = [];
        w.history.unshift({ date, time, ointments: [...checked], operator: nurse });
        applied.push(`${w.location}：${checked.length ? checked.join('、') : '未勾選藥膏'}`);
      });
      rec.wounds.items = applied;
      stampRecordMeta(rec.wounds, time, nurse);
      renderWoundsList();
      document.getElementById("woundSummaryStatus").innerHTML =
        `<b class="text-walnut-900">已換藥 ${escHtml(applied.length)} 處</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【傷口換藥】共 ${applied.length} 處 (${time} ${nurse})`);
      break;
    }
    case 'mental': {
      const place = document.querySelector('input[name="mPlace"]:checked').value;
      const activities = checkedValues('#mentalActivitiesBox input[type="checkbox"]');
      // 活動起迄時間由護理師填寫，與系統的紀錄時間 execTime 各自保存、互不覆蓋
      // （activityTime 為舊版欄位，這裡不刪除也不覆蓋，新資料一律寫 startTime／endTime）
      const startTime = document.getElementById("inputMentalStart").value;
      const endTime = document.getElementById("inputMentalEnd").value;
      const time = getRecordExecTime(activeHour);
      rec.mental.startTime = startTime;
      rec.mental.endTime = endTime;
      rec.mental.place = place;
      rec.mental.activities = activities;
      stampRecordMeta(rec.mental, time, nurse);
      document.getElementById("mentalSummaryStatus").innerHTML = `<b class="text-walnut-900">${escHtml(mentalRecordText(rec.mental))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【精神活動】${mentalRecordText(rec.mental)} (${time} ${nurse})`);
      break;
    }
    case 'belly': {
      // 按摩：獨立卡片、獨立儲存，只寫入 rec.belly，不碰水腫資料
      // 按摩沒有「是／否」：儲存動作本身就代表建立本時段按摩紀錄（以 execTime 為準）
      const parts = Array.from(document.querySelectorAll('#bellyPartsBox input[type="checkbox"]:checked')).map(c => c.value);
      const time = getRecordExecTime(activeHour);
      rec.belly.parts = parts;
      rec.belly.gas = "";   // 一般按摩不記排氣量
      stampRecordMeta(rec.belly, time, nurse);
      document.getElementById("bellySummaryStatus").innerHTML =
        `<b class="text-walnut-900">${escHtml(bellyRecordText(rec.belly))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【按摩】${parts.join("、")} (${time} ${nurse})`);
      break;
    }
    case 'procMassage': {
      // 處置按摩（培雅指定）：手／腳／腹部，勾腹部才記排氣量；獨立於一般按摩 rec.belly
      const parts = Array.from(document.querySelectorAll('#procMassagePartsBox input[type="checkbox"]:checked')).map(c => c.value);
      if (!rec.procMassage) rec.procMassage = { parts: [], gas: "", execTime: "", operator: "" };
      const time = getRecordExecTime(activeHour);
      rec.procMassage.parts = parts;
      rec.procMassage.gas = parts.includes("腹部") ? document.getElementById("selectProcMassageGas").value : "";
      stampRecordMeta(rec.procMassage, time, nurse);
      document.getElementById("procMassageSummaryStatus").innerHTML =
        `<b class="text-walnut-900">${escHtml(procMassageRecordText(rec.procMassage))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【處置按摩】${procMassageRecordText(rec.procMassage)} (${time} ${nurse})`);
      break;
    }
    case 'edema': {
      // 四肢水腫：獨立卡片、獨立儲存，只寫入 rec.edema，不建立按摩紀錄
      // 只有勾選且已選擇程度（1+～4+）的部位才存程度；其餘一律 null（不預設 1+、不寫「無」、不存 placeholder）
      const time = getRecordExecTime(activeHour);
      EDEMA_PARTS.forEach(({ key, suffix }) => {
        const checked = document.getElementById(`chkEdema${suffix}`).checked;
        const level = document.getElementById(`selectEdema${suffix}`).value;
        rec.edema[key] = (checked && level) ? level : null;
      });
      stampRecordMeta(rec.edema, time, nurse);
      document.getElementById("edemaSummaryStatus").innerHTML =
        `<b class="text-walnut-900">水腫 ${escHtml(formatEdemaText(rec.edema))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【四肢水腫評估】${formatEdemaText(rec.edema)} (${time} ${nurse})`);
      break;
    }
    case 'chest': {
      // 蒸氣／拍背／抽痰（量・顏色・濃度・備註）同屬一筆胸腔治療紀錄
      const steam = [];
      if (document.getElementById("chkChestSteam").checked) steam.push("A+E+H/S");
      if (document.getElementById("chkChestHS").checked) steam.push("H/S");   // 與 A+E+H/S 蒸氣分開的獨立項目
      if (document.getElementById("chkChestBack").checked) steam.push("拍背");
      const hasSuction = document.getElementById("chkChestSuction").checked;
      if (hasSuction) steam.push("抽痰");
      const time = getRecordExecTime(activeHour);
      rec.chest.steam = steam;
      rec.chest.suctionAmount = hasSuction ? document.getElementById("selectSuctionAmt").value : "";
      rec.chest.suctionColor = hasSuction ? document.getElementById("selectSuctionColor").value : "";
      rec.chest.suctionDensity = hasSuction ? document.getElementById("selectSuctionDensity").value : "";
      rec.chest.note = document.getElementById("inputSuctionNote").value;
      stampRecordMeta(rec.chest, time, nurse);
      const suctionText = hasSuction
        ? `抽痰 ${rec.chest.suctionAmount}／${rec.chest.suctionColor}／${rec.chest.suctionDensity}`
        : "未執行抽痰";
      document.getElementById("chestSummaryStatus").innerHTML =
        `<b class="text-walnut-900">${escHtml(steam.length ? steam.join('、') : '未勾選處置')}｜${escHtml(suctionText)}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【胸腔治療】${suctionText} (${time} ${nurse})`);
      break;
    }
    case 'sleep': {
      // 睡眠：起迄時間＋狀態複選為同一筆紀錄，共用一組執行時間與護理師
      const states = checkedValues('#sleepStatesBox input[type="checkbox"]');
      const other = states.includes("其他") ? document.getElementById("inputSleepOther").value : "";
      const time = getRecordExecTime(activeHour);
      rec.sleep.startTime = document.getElementById("inputSleepStart").value;
      rec.sleep.endTime = document.getElementById("inputSleepEnd").value;
      rec.sleep.states = states;
      rec.sleep.other = other;
      stampRecordMeta(rec.sleep, time, nurse);
      document.getElementById("sleepSummaryStatus").innerHTML =
        `<b class="text-walnut-900">${escHtml(sleepRecordText(rec.sleep))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【睡眠】${sleepRecordText(rec.sleep)} (${time} ${nurse})`);
      break;
    }
    case 'symptoms': {
      // 症狀：六項固定症狀＋該時段自訂症狀為同一筆紀錄
      const time = getRecordExecTime(activeHour);
      const collected = collectSymptomsFromForm();
      Object.assign(rec.symptoms, collected);
      stampRecordMeta(rec.symptoms, time, nurse);
      document.getElementById("symptomsSummaryStatus").innerHTML =
        `<b class="text-walnut-900">${escHtml(symptomsRecordText(rec.symptoms))}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【症狀】${symptomsRecordText(rec.symptoms)} (${time} ${nurse})`);
      break;
    }
    case 'note': {
      const val = document.getElementById("inputHourNote").value;
      const time = getRecordExecTime(activeHour);
      rec.note = val;
      stampRecordMeta(rec.noteMeta, time, nurse); // 備註本身是字串，metadata 存於 noteMeta
      document.getElementById("noteSummaryStatus").innerHTML = `<b class="text-walnut-900">${escHtml(val ? '已填寫備註（其他）' : '備註（其他）已清空')}</b> (${escHtml(time)} ${escHtml(nurse)})`;
      showToast(`已儲存【${activeHour}:00 備註（其他）】(${time} ${nurse})`);
      break;
    }
  }

  appendCareHistory(rec, itemKey);   // 真正儲存成功後才寫入歷史（第 37 項）
  const editedMeta = CARE_ITEM_META[itemKey] || { icon: "notebook-pen", title: itemKey };
  notifyParentCareEdit(editedMeta.icon, `${activeHour}:00 ${editedMeta.title}`, `執行人員：${nurse}`, nurse);
  renderTimeline();
  renderPreviewList();
  refreshOverviewStats();
  refreshAiHandoverSummary();   // 紀錄變動後同步更新 AI 交班總結
  refreshReminderBadge();       // 完成某一項後，提醒中心即時反映剩餘未完成項目
  clearItemDirty(itemKey);      // 純 UI：清除「尚未儲存」並改顯示該筆紀錄的 execTime／operator
}
