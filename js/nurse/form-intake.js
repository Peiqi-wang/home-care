/* 護理師端｜攝入相關表單：水、牛奶、給藥、點滴
 *
 * 水和牛奶：顯示這個時段該喝多少（培雅指定優先，其次是常規量），勾「與要求量相同」就自動帶入。
 * 存檔時沒填就用要求量；兩個都沒有就不讓存。
 * 給藥：列出這個時段該給的藥，也可以臨時新增藥物。點滴：選項由培雅在後台設定。
 */

// ===== 09/14 會議第 2／3 項：水／牛奶「實際量與要求量相同」直接勾選帶入 =====
// 原則：勾選只把數值帶進畫面上的實際量輸入框，絕不直接寫入 CareMasterDB；
//       正式儲存一律仍由原本的 saveSingleItem('water') / saveSingleItem('milk') 負責。
//       數值來源：培雅指定值優先，其次才是該時段既有的常規值；兩者都沒有就不顯示這個勾選列。

// 水：培雅指定 > 常規值
function getWaterTargetAmount(rec) {
  if (!rec || !rec.water) return { value: "", from: "" };
  if (hasVal(rec.water.peiyaAssigned)) return { value: String(rec.water.peiyaAssigned).trim(), from: "培雅指定" };
  if (hasVal(rec.water.plan) && Number(rec.water.plan) > 0) return { value: String(rec.water.plan).trim(), from: "常規" };
  return { value: "", from: "" };
}

// 兩個值是不是同一個數字
const sameNumber = (a, b) => hasVal(a) && hasVal(b) && Number(a) === Number(b);

// ===== 儲存時採用的數值（2026-09-22 Joyce 確認的規則）=====
//   有自行輸入 → 以護理師輸入的實際量為準
//   完全沒輸入 → 以該時段的要求量（培雅指定 > 常規）記錄
//   兩者都沒有 → 回傳空字串，由 saveSingleItem 擋下不建立紀錄
function resolveWaterSaveValue() {
  const input = document.getElementById("inputActualWater");
  if (input && hasVal(input.value)) return String(input.value).trim();
  const rec = CareMasterDB.hourlyRecords[activeHour];
  return getWaterTargetAmount(rec).value;
}

// 牛奶要存的量：有填就用填的，沒填就用要求量
function resolveMilkSaveValue() {
  const input = document.getElementById("inputMilkActual");
  if (input && hasVal(input.value)) return String(input.value).trim();
  return getMilkTargetAmounts(CareMasterDB.hourlyRecords[activeHour]).total;
}

// 「實際量同計畫量」那個勾選框要不要顯示、要不要打勾
function syncWaterSameAsPlanUI(rec) {
  const row = document.getElementById("waterSameAsPlanRow");
  const chk = document.getElementById("chkWaterSameAsPlan");
  if (!row || !chk) return;
  const target = getWaterTargetAmount(rec);
  row.classList.toggle("hidden", target.value === "");
  const valEl = document.getElementById("waterSameAsPlanValue");
  const srcEl = document.getElementById("waterSameAsPlanSource");
  if (valEl) valEl.innerText = target.value || "—";
  if (srcEl) srcEl.innerText = target.from ? `（${target.from}）` : "";
  // 已有實際紀錄時以已儲存的值為準：相同才顯示打勾，不會反過來覆蓋 actual
  chk.checked = target.value !== "" && sameNumber(rec.water.actual, target.value);
}

// 勾了「同計畫量」就直接把計畫量帶進去
function onWaterSameAsPlanChange() {
  const chk = document.getElementById("chkWaterSameAsPlan");
  const input = document.getElementById("inputActualWater");
  const rec = CareMasterDB.hourlyRecords[activeHour];
  if (!chk || !input || !rec) return;
  if (chk.checked) {
    const target = getWaterTargetAmount(rec);
    if (target.value !== "") input.value = target.value;   // 只帶入畫面欄位
  }
  // 取消勾選：保留目前數值讓護理師自行修改，不清空、也不寫入任何資料
}

// 護理師自己改了實際量且與要求量不同時，勾選自動取消（純畫面同步）
function onWaterActualInput() {
  const chk = document.getElementById("chkWaterSameAsPlan");
  const input = document.getElementById("inputActualWater");
  const rec = CareMasterDB.hourlyRecords[activeHour];
  if (!chk || !input || !rec) return;
  chk.checked = sameNumber(input.value, getWaterTargetAmount(rec).value);
}

// 牛奶：要求量＝培雅指定優先，其次沿用常規內容；DM＋D+ 合計為「本次要求的牛奶總量」
// （護理師端已改為單一「牛奶實際量」欄位，DM／D+ 僅作為要求量來源與舊資料相容）
function getMilkTargetAmounts(rec) {
  if (!rec || !rec.milk) return { dm: "", low: "", total: "", from: "" };
  const m = rec.milk;
  // 培雅臨時指定的總量（後台設定「臨時指定」）優先
  const assigned = parseFloat(m.peiyaAssigned);
  if (assigned > 0) return { dm: "", low: "", total: String(assigned), from: "培雅指定" };
  const dm = hasVal(m.peiyaAssignedDM) ? String(m.peiyaAssignedDM).trim()
    : (hasVal(m.planDM) ? String(m.planDM).trim() : "");
  const low = hasVal(m.peiyaAssignedLowRes) ? String(m.peiyaAssignedLowRes).trim()
    : (hasVal(m.planLowRes) ? String(m.planLowRes).trim() : "");
  const from = (hasVal(m.peiyaAssignedDM) || hasVal(m.peiyaAssignedLowRes)) ? "培雅指定" : (dm || low ? "常規" : "");
  // 沒有任何要求值時不自行產生數字
  const total = (dm === "" && low === "") ? "" : String((Number(dm) || 0) + (Number(low) || 0));
  return { dm, low, total, from };
}

// 牛奶實際量（單一欄位）：新資料以 rec.milk.actual 為主，
// 舊資料沒有 actual 時 fallback 為 actualDM + actualLowRes，避免既有紀錄消失
function getMilkActualTotal(m) {
  if (!m) return null;
  if (hasVal(m.actual)) return Number(m.actual);
  if (hasVal(m.actualDM) || hasVal(m.actualLowRes)) return (Number(m.actualDM) || 0) + (Number(m.actualLowRes) || 0);
  return null;
}
// 牛奶有沒有實際紀錄
const hasMilkActual = (m) => getMilkActualTotal(m) !== null;

// 蛋白粉文字（沒勾選就回傳空字串；不換算 c.c.／熱量／Intake）
function milkProteinText(m) {
  const pp = m && m.proteinPowder;
  if (!pp || !pp.checked) return "";
  return hasVal(pp.scoops) ? `蛋白粉 ${pp.scoops} 匙` : "蛋白粉";
}

// 牛奶紀錄的完整文字（預覽／歷史／摘要共用）
function milkRecordText(m) {
  const total = getMilkActualTotal(m);
  const pt = milkProteinText(m);
  return `${total === null ? "—" : total} c.c.${pt ? "＋" + pt : ""}`;
}

// 牛奶的「同計畫量」勾選框，邏輯跟水一樣
function syncMilkSameAsPlanUI(rec) {
  const row = document.getElementById("milkSameAsPlanRow");
  const chk = document.getElementById("chkMilkSameAsPlan");
  if (!row || !chk) return;
  const t = getMilkTargetAmounts(rec);
  const hasTarget = t.total !== "";
  row.classList.toggle("hidden", !hasTarget);
  const valEl = document.getElementById("milkSameAsPlanValue");
  const srcEl = document.getElementById("milkSameAsPlanSource");
  if (valEl) valEl.innerText = t.total || "—";
  if (srcEl) {
    // DM／D+ 各多少在卡片標題列已經寫了，這裡只標來源
    srcEl.innerText = t.from ? `（${t.from}）` : "";
  }
  chk.checked = hasTarget && sameNumber(getMilkActualTotal(rec.milk), t.total);
}

// 牛奶勾了「同計畫量」就帶入計畫量
function onMilkSameAsPlanChange() {
  const chk = document.getElementById("chkMilkSameAsPlan");
  const rec = CareMasterDB.hourlyRecords[activeHour];
  if (!chk || !rec) return;
  if (chk.checked) {
    const t = getMilkTargetAmounts(rec);
    if (t.total !== "") document.getElementById("inputMilkActual").value = t.total;   // 只帶入畫面欄位
  }
  // 取消勾選：保留目前數值讓護理師自行修改，不清空、也不寫入任何資料
}

// 自己改了牛奶量，就把「同計畫量」取消勾選
function onMilkActualInput() {
  const chk = document.getElementById("chkMilkSameAsPlan");
  const rec = CareMasterDB.hourlyRecords[activeHour];
  if (!chk || !rec) return;
  const t = getMilkTargetAmounts(rec);
  chk.checked = t.total !== "" && sameNumber(document.getElementById("inputMilkActual").value, t.total);
}

// 蛋白粉：勾選後才顯示匙數欄位
function onMilkProteinToggle() {
  const chk = document.getElementById("chkMilkProtein");
  const box = document.getElementById("milkProteinBox");
  if (!chk || !box) return;
  box.classList.toggle("hidden", !chk.checked);
  box.classList.toggle("flex", chk.checked);
  if (!chk.checked) document.getElementById("inputMilkScoops").value = "";
}

// ===== 給藥：護理師自行新增藥物（只記錄名稱＋頻率，不推算給藥時段）=====
function toggleAddMedForm(force) {
  const box = document.getElementById("addMedForm");
  if (!box) return;
  const show = (force === undefined) ? box.classList.contains("hidden") : !!force;
  box.classList.toggle("hidden", !show);
  if (!show) {
    document.getElementById("inputNewMedName").value = "";
    document.getElementById("inputNewMedQh").value = "";
    document.getElementById("inputNewMedOther").value = "";
  }
}

// 新增藥物時，依頻率顯示要填的欄位
function onNewMedFreqChange() {
  const freq = document.getElementById("selectNewMedFreq").value;
  const qh = document.getElementById("newMedQhBox");
  const other = document.getElementById("newMedOtherBox");
  qh.classList.toggle("hidden", freq !== "Q-h");
  qh.classList.toggle("flex", freq === "Q-h");
  other.classList.toggle("hidden", freq !== "其他");
}

// 護理師自己加一種藥
function addCustomMedication() {
  const name = String(document.getElementById("inputNewMedName").value || "").trim();
  if (!name) { showToast("請輸入藥物名稱"); return; }
  const sel = document.getElementById("selectNewMedFreq").value;
  let freq = sel;
  if (sel === "Q-h") {
    const hrs = String(document.getElementById("inputNewMedQh").value || "").trim();
    if (!hrs) { showToast("請填寫 Q-h 的小時間隔"); return; }
    freq = `Q${hrs}h`;
  } else if (sel === "其他") {
    freq = String(document.getElementById("inputNewMedOther").value || "").trim();
    if (!freq) { showToast("請填寫頻率"); return; }
  }
  // hours 留空：本輪未確認護理師可自行設定給藥時鐘時間，因此不推算任何固定時段，
  // isMedicationDue() 會因為沒有 hours 而一律回傳 false，不會自動變成「目前需執行」
  CareMasterDB.medicationOrders.push({ name, freq, hours: [], addedByNurse: true });
  toggleAddMedForm(false);
  renderMedsListForHour(activeHour);   // 不需重新整理頁面
  if (window.lucide) lucide.createIcons();
  showToast(`已新增藥物【${name}】${freq}`);
}

// 水：實際量＋未消化（未消化不納入 Intake／Output／Total）
function waterRecordText(w) {
  if (!w) return "";
  const base = `${hasVal(w.actual) ? w.actual : "—"} c.c.`;
  const ud = w.undigested;
  if (!ud || !ud.checked) return base;
  const bits = [hasVal(ud.amount) ? `${ud.amount} c.c.` : "", hasVal(ud.color) ? ud.color : ""].filter(Boolean).join("／");
  return `${base}　未消化：${bits || "—"}`;
}

// 未消化：勾選後才啟用量與顏色（keepValue=true 用於回填時，只同步 disabled 不清空）
function onWaterUndigestedToggle(keepValue) {
  const chk = document.getElementById("chkWaterUndigested");
  if (!chk) return;
  ["inputWaterUndigestedAmt", "inputWaterUndigestedColor"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = !chk.checked;
    if (!chk.checked && !keepValue) el.value = "";
  });
}

// 排便：有勾腹部按摩時才在文字尾端加上（與獨立按摩卡 rec.belly 無關）
const stoolMassageText = (st) => {
  if (!st) return "";
  let t = "";
  if (st.anal && st.anal.checked) t += `／Anal 排便${hasVal(st.anal.amount) ? " " + st.anal.amount + (/^\s*\d+(\.\d+)?\s*$/.test(st.anal.amount) ? " c.c." : "") : ""}`;
  if (st.abdominalMassage) t += "／腹部按摩";
  return t;
};
// 按摩文字：新資料用部位；舊資料只有排氣量時照舊顯示，不遺失
const bellyRecordText = (b) => {
  if (!b) return "";
  const parts = Array.isArray(b.parts) && b.parts.length ? `部位 ${b.parts.join("、")}` : "已執行";
  return hasVal(b.gas) ? `${parts}／排氣 ${b.gas}` : parts;
};
// 按摩紀錄轉成一句話
const procMassageRecordText = (m) => {
  if (!m) return "";
  const parts = Array.isArray(m.parts) && m.parts.length ? m.parts.join("、") : "未選部位";
  return `部位 ${parts}${hasVal(m.gas) ? `／排氣 ${m.gas}` : ""}`;
};

// 水的卡片下方那行「實際記錄」
function updateWaterSummary(w) {
  const el = document.getElementById("waterActualStatus");
  if (w.actual !== null && w.actual !== "") {
    el.innerHTML = `<b class="text-walnut-900">實際記錄：${escHtml(waterRecordText(w))}</b> (${metaText(w)})`;
  } else {
    el.innerText = "實際填寫：未填寫";
  }
}

// 牛奶的卡片下方那行「實際記錄」
function updateMilkSummary(m) {
  const el = document.getElementById("milkActualStatus");
  if (hasMilkActual(m)) {
    el.innerHTML = `<b class="text-walnut-900">實際記錄：${escHtml(milkRecordText(m))}</b> (${metaText(m)})`;
  } else {
    el.innerText = "尚未填寫牛奶實際量";
  }
}

// 4. 藥物清單生成
// 藥物是否「此時應執行」的統一判斷（renderMedsListForHour 與 getRequiredCareItemsForHour 共用）
//   hours    ：醫囑時間，必須包含這個小時
//   weekdays ：只有特定星期才執行的醫囑（JS getDay()：0=週日 … 6=週六），
//              例如 Iron 為 [2, 4, 6] → 只有星期二／四／六的 21:00 才算常規用藥
function isMedicationDue(order, hour, date) {
  if (!order || !Array.isArray(order.hours) || !order.hours.includes(hour)) return false;
  if (Array.isArray(order.weekdays) && order.weekdays.length > 0) {
    const d = (date instanceof Date) ? date : new Date();
    return order.weekdays.includes(d.getDay());
  }
  return true;
}

// 藥名下方的時間說明：培雅指定了才有時間
function medTimeText(m) {
  if (!Array.isArray(m.hours) || !m.hours.length) return "未指定時間";
  const days = Array.isArray(m.weekdays) && m.weekdays.length ? `・週${m.weekdays.map(d => "日一二三四五六"[d]).join("/")}` : "";
  return `培雅指定 ${m.hours.join("-")}${days}`;
}

// 列出這個時段要吃的藥
function renderMedsListForHour(h) {
  const container = document.getElementById("medsGrid");
  const rec = CareMasterDB.hourlyRecords[h];
  // 這個時段若已有實際儲存的用藥紀錄，優先還原護理師當時的勾選，不要被醫囑推薦洗掉
  const saved = (rec && rec.meds && rec.meds.execTime) ? rec.meds.items : null;
  const nurseMeds = nurseMedicationOrders();
  if (nurseMeds.length === 0) {
    container.innerHTML = `<p class="text-xs text-walnut-400 italic sm:col-span-2 lg:col-span-3">目前公版沒有常規藥物項目，請由下方「＋ 新增藥物」自行新增後再勾選紀錄</p>`;
    return;
  }
  container.innerHTML = nurseMeds.map(m => {
    const isDue = isMedicationDue(m, h);
    const isChecked = saved ? saved.includes(m.name) : isDue;
    return `
      <label class="p-2.5 rounded-xl border flex items-center space-x-2 cursor-pointer transition-all ${
        isDue ? 'bg-honey-50 border-honey-300 font-bold' : 'bg-white border-walnut-200'
      }">
        <input type="checkbox" data-med-name="${escHtml(m.name)}" ${isChecked ? 'checked' : ''} class="rounded text-honey-600">
        <div>
          <span class="text-xs text-walnut-800 block">${escHtml(m.name)}${m.addedByPeiya ? ' <span class="text-xs font-bold text-plum-700 bg-plum-50 border border-plum-100 px-1 rounded">培雅設定</span>' : ''}</span>
          <span class="text-xs text-walnut-400 font-mono">${escHtml(m.freq)}</span>
          <span class="text-xs block ${(Array.isArray(m.hours) && m.hours.length) ? 'text-plum-700 font-bold' : 'text-walnut-400'}">${escHtml(medTimeText(m))}</span>
        </div>
      </label>
    `;
  }).join('');
}

// IV 點滴項目下拉：公版「其他」＋培雅於後台新增的選項
function renderIvPresetOptions(selected) {
  const sel = document.getElementById("selectIvPreset");
  if (!sel) return;
  const opts = ["其他"].concat((CareMasterDB.ivPresetOptions || []).filter(o => o && o !== "其他"));
  if (selected && !opts.includes(selected)) opts.push(selected);   // 舊紀錄的選項被刪除後仍能顯示
  sel.innerHTML = opts.map(o => `<option value="${escHtml(o)}">${escHtml(o)}</option>`).join("");
  sel.value = selected || "其他";
}
