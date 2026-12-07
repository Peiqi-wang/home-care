/* 護理師端｜交班
 *
 * AI 交班總結：把今天的紀錄自動整理成一段話（規則式整理，不是真的 AI 模型）。
 * 護理師交班留言：00-08／08-20／20-24 三段各自填寫、各自儲存，也能看上一班留了什麼。
 */

// ===== 4.(B) AI 交班總結（Prototype 自動彙整）=====
// 原則：
//   1. 只彙整「目前實際已保存的照護紀錄」（hourlyRecords 的實際欄位）
//   2. 沒有紀錄的項目不顯示，也不補 0 或任何預設值
//   3. 培雅指定值（peiyaAssigned／plan）不列入，一律以護理師實際紀錄為準
//   4. 不做醫療診斷、風險判斷或病況推測，只做資料彙整
function generateHandoverSummary() {
  const recs = [];
  for (let i = 0; i < 24; i++) {
    const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
    if (r) recs.push(r);
  }
  // 把「120 c.c.」這種字串轉成數字
  const toNum = (v) => {
    if (!hasVal(v)) return null;
    const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
    return isNaN(n) ? null : n;
  };
  // 時段列成「08:00、09:00」
  const hourList = (arr) => arr.map(r => `${r.hour}:00`).join("、");
  const sections = [];
  // 有內容才加一個區塊
  const addSection = (title, lines) => {
    if (lines.length) sections.push(`■ ${title}\n` + lines.map(l => "• " + l).join("\n"));
  };

  // 1. 飲食／輸液
  const intakeLines = [];
  // 只採計「實際有填寫的水分紀錄」；舊資料中沒有執行時間又為 0 的欄位視為未紀錄，不列入筆數
  const waterRecs = recs.filter(r => hasVal(r.water.actual)
    && (hasVal(r.water.execTime) || hasVal(r.water.operator) || (toNum(r.water.actual) || 0) > 0));
  if (waterRecs.length) {
    const sum = waterRecs.reduce((t, r) => t + (toNum(r.water.actual) || 0), 0);
    intakeLines.push(`水：累計 ${sum} c.c.（${waterRecs.length} 筆，時段 ${hourList(waterRecs)}）`);
  }
  const milkRecs = recs.filter(r => hasMilkActual(r.milk));
  if (milkRecs.length) {
    const sumMilk = milkRecs.reduce((t, r) => t + (getMilkActualTotal(r.milk) || 0), 0);
    const ppRecs = milkRecs.filter(r => r.milk.proteinPowder && r.milk.proteinPowder.checked);
    const ppText = ppRecs.length ? `；蛋白粉 ${ppRecs.map(r => `${r.hour}:00 ${milkProteinText(r.milk)}`).join("、")}` : "";
    intakeLines.push(`牛奶：累計 ${sumMilk} c.c.（${milkRecs.length} 筆，時段 ${hourList(milkRecs)}）${ppText}`);
  }
  // IV：優先呈現護理師實際填寫的內容＋輸液量；舊資料只有 type 時 fallback 顯示舊值
  const ivRecs = recs.filter(r => hasVal(r.iv.type) || hasVal(r.iv.custom) || hasVal(r.iv.ml));
  if (ivRecs.length) {
    const ivText = (iv) => {
      if (hasVal(iv.custom)) return `${iv.custom}${hasVal(iv.ml) ? ` ${iv.ml} ML` : ""}`;
      if (hasVal(iv.ml)) return `${iv.ml} ML`;
      return iv.type;
    };
    intakeLines.push(`IV：${ivRecs.map(r => `${hasVal(r.iv.execTime) ? r.iv.execTime : r.hour + ":00"} ${ivText(r.iv)}`).join("、")}`);
  }
  addSection("飲食／輸液", intakeLines);

  // 2. 排泄（引流量已納入每月總表的 Output 公式，這裡僅條列當日實際引流紀錄）
  const excLines = [];
  const urineRecs = recs.filter(r => hasVal(r.urine.amount));
  if (urineRecs.length) {
    const sum = urineRecs.reduce((t, r) => t + (toNum(r.urine.amount) || 0), 0);
    const colors = [...new Set(urineRecs.map(r => r.urine.color).filter(hasVal))];
    const seds = [...new Set(urineRecs.map(r => r.urine.sediment).filter(hasVal))];
    excLines.push(`排尿：累計 ${sum} c.c.（${urineRecs.length} 筆，時段 ${hourList(urineRecs)}）`
      + (colors.length ? `；顏色 ${colors.join("／")}` : "")
      + (seds.length ? `；沉澱物 ${seds.join("／")}` : ""));
  }
  const stoolRecs = recs.filter(r => hasVal(r.stool.amount));
  if (stoolRecs.length) {
    excLines.push(`排便：${stoolRecs.map(r => `${r.stool.time || r.hour + ":00"} ${r.stool.amount}`
      + (hasVal(r.stool.nature) ? `（性質 ${r.stool.nature}` : "")
      + (hasVal(r.stool.nature) && hasVal(r.stool.gas) ? `／排氣 ${r.stool.gas}` : (hasVal(r.stool.gas) ? `（排氣 ${r.stool.gas}` : ""))
      + ((hasVal(r.stool.nature) || hasVal(r.stool.gas)) ? "）" : "")
      + (hasVal(r.stool.custom) ? `／${r.stool.custom}` : "")).join("；")}`);
  }
  const drainRecs = recs.filter(r => hasDrainRecord(r.drainage));
  if (drainRecs.length) {
    excLines.push(`引流：${drainRecs.map(r => `${r.hour}:00 ${drainRecordText(r.drainage)}`).join("、")}`);
  }
  addSection("排泄", excLines);

  // 3. 生命徵象與測量資料
  const vitalFields = [["bp", "BP"], ["hr", "HR"], ["bt", "BT"], ["rr", "RR"], ["spo2", "SpO₂"]];
  const vitalLines = [];
  const vitalRecs = recs.filter(r => vitalFields.some(([k]) => hasVal(r.vitals[k])));
  if (vitalRecs.length) {
    const last = vitalRecs[vitalRecs.length - 1];
    const txt = vitalFields.filter(([k]) => hasVal(last.vitals[k]))
      .map(([k, label]) => `${label} ${last.vitals[k]}${k === "bt" ? "°C" : ""}`).join("、");
    vitalLines.push(`生命徵象：共 ${vitalRecs.length} 筆（時段 ${hourList(vitalRecs)}）；最新 ${metaText(last.vitals)} － ${txt}`);
  }
  const sugarRecs = recs.filter(r => hasVal(r.glucose.sugar));
  if (sugarRecs.length) {
    vitalLines.push(`血糖：${sugarRecs.map(r => `${r.hour}:00 ${r.glucose.sugar}`).join("、")}`);
  }
  const insulinRecs = recs.filter(r => hasVal(r.glucose.insulin));
  if (insulinRecs.length) {
    vitalLines.push(`胰島素：${insulinRecs.map(r => `${r.hour}:00 ${r.glucose.insulin}`).join("、")}`);
  }
  addSection("生命徵象與測量資料", vitalLines);

  // 4. 當日照護處置（依實際紀錄，未執行的項目不列出）
  const careLines = [];
  const turnRecs = recs.filter(r => hasVal(r.turn.execTime) && hasVal(r.turn.position));
  if (turnRecs.length) {
    careLines.push(`翻身：${turnRecs.length} 次（${turnRecs.map(r => `${r.turn.execTime} ${r.turn.position}`).join("、")}）`);
  }
  const cleanRecs = recs.filter(r => Array.isArray(r.clean.items) && r.clean.items.length);
  if (cleanRecs.length) {
    careLines.push(`身體清潔：${cleanRecs.map(r => `${r.hour}:00 ${r.clean.items.join("、")}`).join("；")}`);
  }
  const woundRecs = recs.filter(r => Array.isArray(r.wounds.items) && r.wounds.items.length);
  if (woundRecs.length) {
    careLines.push(`傷口／塗藥：${woundRecs.map(r => `${r.hour}:00 ${r.wounds.items.join("、")}`).join("；")}`);
  }
  const bellyRecs = recs.filter(r => hasVal(r.belly.execTime));
  if (bellyRecs.length) {
    careLines.push(`按摩：${bellyRecs.map(r => `${r.belly.execTime}（${bellyRecordText(r.belly)}）`).join("、")}`);
  }
  const procRecs = recs.filter(r => r.procMassage && hasVal(r.procMassage.execTime));
  if (procRecs.length) {
    careLines.push(`處置按摩：${procRecs.map(r => `${r.procMassage.execTime}（${procMassageRecordText(r.procMassage)}）`).join("、")}`);
  }
  const edemaRecs = recs.filter(r => hasVal(r.edema.execTime)
    && EDEMA_PARTS.some(({ key }) => hasVal(r.edema[key])));
  if (edemaRecs.length) {
    careLines.push(`水腫：${edemaRecs.map(r => `${r.edema.execTime} ${formatEdemaText(r.edema)}`).join("；")}`);
  }
  const chestRecs = recs.filter(r => (Array.isArray(r.chest.steam) && r.chest.steam.length) || hasVal(r.chest.note));
  if (chestRecs.length) {
    careLines.push(`胸腔治療：${chestRecs.map(r => {
      const items = (r.chest.steam || []).join("、") || "（未勾選處置）";
      const suction = (r.chest.steam || []).includes("抽痰")
        ? `［抽痰 ${r.chest.suctionAmount || "未選"}／${r.chest.suctionColor || "未選"}／${r.chest.suctionDensity || "未選"}］` : "";
      return `${r.hour}:00 ${items}${suction}${hasVal(r.chest.note) ? `／${r.chest.note}` : ""}`;
    }).join("；")}`);
  }
  const medRecs = recs.filter(r => (Array.isArray(r.meds.items) && r.meds.items.length) || hasVal(r.meds.note));
  if (medRecs.length) {
    careLines.push(`藥物：${medRecs.map(r => `${r.hour}:00 ${(r.meds.items || []).join("、")}${hasVal(r.meds.note) ? `（備註：${r.meds.note}）` : ""}`).join("；")}`);
  }
  addSection("當日照護處置", careLines);

  // 5. 精神活動：一律沿用畫面共用的 mentalRecordText()（起迄時間優先，舊 activityTime 仍可 fallback）
  const mentalRecs = recs.filter(r => hasVal(r.mental.execTime));
  if (mentalRecs.length) {
    addSection("精神活動", mentalRecs.map(r => mentalRecordText(r.mental)));
  }

  // 5-B. 睡眠：沿用 sleepRecordText()，不另外拼一套格式
  const sleepRecs = recs.filter(r => r.sleep && hasVal(r.sleep.execTime));
  if (sleepRecs.length) {
    addSection("睡眠", sleepRecs.map(r => sleepRecordText(r.sleep)));
  }

  // 5-C. 症狀：沿用 hasSymptomRecord()／symptomsRecordText()，含該時段自訂的其他症狀
  const symptomRecs = recs.filter(r => hasVal(r.symptoms && r.symptoms.execTime) && hasSymptomRecord(r.symptoms));
  if (symptomRecs.length) {
    addSection("症狀", symptomRecs.map(r =>
      `${hasVal(r.symptoms.execTime) ? r.symptoms.execTime : r.hour + ":00"} ${symptomsRecordText(r.symptoms)}`));
  }

  // 6. 備註
  const noteRecs = recs.filter(r => hasVal(r.note));
  if (noteRecs.length) {
    addSection("備註／需注意事項", noteRecs.map(r => `${r.hour}:00 ${r.note}（${metaText(r.noteMeta)}）`));
  }

  if (!sections.length) return "目前尚無可彙整的照護紀錄";
  return sections.join("\n\n");
}

// 產生摘要並更新畫面（唯讀），同時回寫 CareMasterDB.handover.aiSummary 供報表匯出使用
function refreshAiHandoverSummary() {
  const text = generateHandoverSummary();
  CareMasterDB.handover.aiSummary = text;
  const box = document.getElementById("aiSummaryBox");
  if (box) box.innerText = text;
  return text;
}

const HANDOVER_SLOTS = ["00-08", "08-20", "20-24"];

// 只有 00-08 大夜的上一班（前一天 20-24 小夜）不在同一頁畫面上，需要額外顯示；
// 08-20 白班的上一班是今天的 00-08、20-24 小夜的上一班是今天的 08-20，
// 這兩個同一頁往上滑就看得到，不用再重複顯示一次
function togglePrevShiftNote(slot) {
  const box = document.getElementById(`prevShiftNote-${slot}`);
  if (!box) return;
  if (box.classList.contains("hidden")) {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const rec = CareMasterDB.handoverByDate && CareMasterDB.handoverByDate[dateStr];
    const text = (rec && rec.nurseNotes && rec.nurseNotes["20-24"]) || "";
    document.getElementById(`prevShiftNoteLabel-${slot}`).textContent = `${dateStr} 20-24 小夜`;
    document.getElementById(`prevShiftNoteText-${slot}`).textContent = text || "（上一班尚未留下交班文字）";
    box.classList.remove("hidden");
  } else {
    box.classList.add("hidden");
  }
}

// 把交班欄位填回畫面
function renderHandoverUI() {
  if (!CareMasterDB.handover.nurseNotes) CareMasterDB.handover.nurseNotes = {};
  HANDOVER_SLOTS.forEach(slot => {
    const el = document.getElementById(`nurseHandoverText-${slot}`);
    if (el) el.value = CareMasterDB.handover.nurseNotes[slot] || "";
    setHandoverDirty(slot, false);
  });
  // AI 交班總結每次顯示交班頁面時依目前最新紀錄重新產生（不覆蓋護理師手動交班文字）
  refreshAiHandoverSummary();
}

// 交班文字框只要跟目前已儲存的內容不一樣，就顯示「未儲存」；改回跟已儲存內容一樣就不顯示
function markHandoverDirty(slot) {
  const el = document.getElementById(`nurseHandoverText-${slot}`);
  const saved = (CareMasterDB.handover.nurseNotes && CareMasterDB.handover.nurseNotes[slot]) || "";
  setHandoverDirty(slot, el ? el.value !== saved : false);
}

// 交班內容改了還沒存，就亮「未儲存」
function setHandoverDirty(slot, isDirty) {
  const badge = document.getElementById(`unsavedBadge-${slot}`);
  if (!badge) return;
  if (isDirty) {
    badge.textContent = "未儲存";
    badge.className = "text-xs font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full";
  } else {
    badge.textContent = "已儲存";
    badge.className = "text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full";
  }
}

// 存某一班的交班內容
function saveHandoverNote(slot) {
  if (!CareMasterDB.handover.nurseNotes) CareMasterDB.handover.nurseNotes = {};
  const el = document.getElementById(`nurseHandoverText-${slot}`);
  CareMasterDB.handover.nurseNotes[slot] = el ? el.value : "";
  setHandoverDirty(slot, false);
  showToast(`${slot} 交班紀錄已順利儲存`);
}
