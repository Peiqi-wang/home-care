/* 護理師端｜身體狀況表單：睡眠、精神、引流、症狀、水腫、按摩、排便、翻身
 *
 * 這些項目的表單小幫手：勾了某個選項才顯示對應欄位、自訂症狀的新增刪除、
 * 把填好的內容整理成一句好讀的文字（給摘要、預覽、歷史紀錄用）。
 * 培雅在後台新增的症狀，也會在頁面載入時插進症狀清單。
 */

// ================= 睡眠 / 症狀 / 引流 / 精神活動：共用的顯示文字與表單輔助 =================

// 睡眠：09:30～11:20　熟睡、哼哼聲
function sleepRecordText(sl) {
  if (!sl) return "";
  const range = (hasVal(sl.startTime) || hasVal(sl.endTime))
    ? `${sl.startTime || "—"}～${sl.endTime || "—"}` : "";
  const states = (Array.isArray(sl.states) ? sl.states : [])
    .map(v => (v === "其他" && hasVal(sl.other)) ? `其他（${sl.other}）` : v);
  return [range, states.join("、")].filter(Boolean).join("　") || "未填寫";
}

// 精神活動：09:30～10:00　客廳 · 看電視、聊天（舊資料只有 activityTime 時沿用它）
function mentalRecordText(mt) {
  if (!mt) return "";
  const range = (hasVal(mt.startTime) || hasVal(mt.endTime))
    ? `${mt.startTime || "—"}～${mt.endTime || "—"}`
    : (hasVal(mt.activityTime) ? mt.activityTime : "");
  const acts = (mt.activities || []).length ? " · " + mt.activities.join("、") : "";
  return `${range ? range + "　" : ""}${mt.place || ""}${acts}`;
}

// 睡眠勾了「其他」才顯示輸入框
function onSleepOtherToggle() {
  const chk = document.getElementById("chkSleepOther");
  const box = document.getElementById("sleepOtherBox");
  if (!chk || !box) return;
  box.classList.toggle("hidden", !chk.checked);
  if (!chk.checked) document.getElementById("inputSleepOther").value = "";
}

// 引流：既有通用引流 + 新增的胃液引流／PTCD（可辨識的 c.c. 會計入每月總表 Output）
function drainRecordText(d) {
  if (!d) return "";
  const parts = [];
  if (hasVal(d.amount)) parts.push(`引流: ${d.amount}（${d.nature || "—"}）`);
  const g = d.gastric, pt = d.ptcd;
  if (g && g.checked) parts.push(`胃液引流：${g.color || "—"}／${hasVal(g.amount) ? g.amount + " c.c." : "—"}`);
  if (pt && pt.checked) parts.push(`PTCD：${pt.color || "—"}／${hasVal(pt.amount) ? pt.amount + " c.c." : "—"}`);
  return parts.length ? parts.join("　") : "未填寫";
}
// 引流有沒有填任何東西
const hasDrainRecord = (d) => !!d && (hasVal(d.amount) || (d.gastric && d.gastric.checked) || (d.ptcd && d.ptcd.checked));

// 勾選後才啟用該組顏色與量
function onDrainTypeToggle() {
  [["chkDrainGastric", "inputDrainGastricColor", "inputDrainGastricAmt"],
   ["chkDrainPtcd", "inputDrainPtcdColor", "inputDrainPtcdAmt"]].forEach(([c, a, b]) => {
    const chk = document.getElementById(c);
    if (!chk) return;
    [a, b].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.disabled = !chk.checked;
      if (!chk.checked) el.value = "";
    });
  });
}

// ===== 症狀：六項固定症狀（次數／起迄時間）＋該時段專屬的自訂症狀 =====
const SYMPTOM_FIELDS = [
  { key: "cough",            id: "SymCough",  label: "咳嗽",   type: "count" },
  { key: "sneeze",           id: "SymSneeze", label: "打噴嚏", type: "count" },
  { key: "pain",             id: "SymPain",   label: "疼痛",   type: "time" },
  { key: "hyperventilation", id: "SymHyper",  label: "過度換氣", type: "time" },
  { key: "nausea",           id: "SymNausea", label: "噁心",   type: "count" },
  { key: "vomit",            id: "SymVomit",  label: "嘔吐",   type: "count" }
];

// 0914 會議：培雅後台新增的症狀項目（次數或起迄時間），插入症狀卡片並併入 SYMPTOM_FIELDS，
// 後續的還原／收集／文字摘要全部沿用同一套邏輯
(function injectExtraSymptoms() {
  const grid = document.getElementById("chkSymVomit") && document.getElementById("chkSymVomit").closest(".grid");
  (CareMasterDB.extraSymptomOptions || []).forEach((opt, i) => {
    if (!opt || !opt.label) return;
    const key = opt.key || `extra_${i}`;
    const id = `SymX${i}`;
    const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const type = opt.type === "time" ? "time" : "count";
    SYMPTOM_FIELDS.push({ key, id, label: opt.label, type });
    if (!grid) return;
    const inputs = type === "count"
      ? `<span class="text-[10px] text-walnut-500 font-bold">次數</span><input type="number" id="input${id}Count" placeholder="次" class="w-16 border-b font-mono font-bold" disabled>`
      : `<span class="text-[10px] text-walnut-500 font-bold">開始</span><input type="time" id="input${id}Start" class="border-b font-mono font-bold" disabled><span class="text-[10px] text-walnut-500 font-bold">結束</span><input type="time" id="input${id}End" class="border-b font-mono font-bold" disabled>`;
    grid.insertAdjacentHTML("beforeend", `
            <div class="bg-white p-2.5 rounded-xl border flex flex-wrap items-center gap-2">
              <label class="font-bold flex items-center gap-1.5 cursor-pointer min-w-[92px]"><input type="checkbox" id="chk${id}" onchange="onSymptomToggle()" class="w-3.5 h-3.5 accent-honey-600"> ${esc(opt.label)}</label>
              ${inputs}
              <span class="text-[9px] font-bold text-plum-700 bg-plum-50 border border-plum-100 px-1 rounded">培雅新增</span>
            </div>`);
  });
})();

// 症狀勾了才能填嚴重程度
function onSymptomToggle() {
  SYMPTOM_FIELDS.forEach(f => {
    const chk = document.getElementById(`chk${f.id}`);
    if (!chk) return;
    const ids = f.type === "count" ? [`input${f.id}Count`] : [`input${f.id}Start`, `input${f.id}End`];
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.disabled = !chk.checked;
      if (!chk.checked) el.value = "";
    });
  });
}

// 自訂症狀：只存在於目前時段的 rec.symptoms.custom，不加入任何全域症狀選項
function renderCustomSymptomRows(list) {
  const box = document.getElementById("customSymptomBox");
  if (!box) return;
  const items = Array.isArray(list) ? list : [];
  box.innerHTML = items.map((it, i) => `
    <div class="flex items-center gap-2 custom-symptom-row">
      <input type="text" value="${String(it && it.name || "").replace(/"/g, '&quot;')}" placeholder="請輸入其他症狀名稱"
             class="custom-symptom-name flex-1 min-w-0 p-1.5 border border-walnut-300 rounded-lg focus:outline-none">
      <button type="button" onclick="removeCustomSymptomRow(${i})" class="text-[10px] font-bold text-walnut-400 hover:text-red-600 flex-shrink-0">移除</button>
    </div>`).join("");
}

// 讀出自訂症狀那幾列
function readCustomSymptomRows() {
  return Array.from(document.querySelectorAll("#customSymptomBox .custom-symptom-name"))
    .map(el => ({ name: String(el.value || "").trim() }));
}

// 多加一列自訂症狀
function addCustomSymptomRow() {
  const list = readCustomSymptomRows();
  list.push({ name: "" });
  renderCustomSymptomRows(list);
}

// 刪掉某一列自訂症狀
function removeCustomSymptomRow(index) {
  const list = readCustomSymptomRows();
  list.splice(index, 1);
  renderCustomSymptomRows(list);
}

// 切到某個時段時，把之前存的症狀填回表單
function restoreSymptomsInputs(sym) {
  const data = sym || {};
  SYMPTOM_FIELDS.forEach(f => {
    const item = data[f.key] || {};
    const chk = document.getElementById(`chk${f.id}`);
    if (chk) chk.checked = !!item.checked;
    if (f.type === "count") {
      const el = document.getElementById(`input${f.id}Count`);
      if (el) el.value = hasVal(item.count) ? item.count : "";
    } else {
      const st = document.getElementById(`input${f.id}Start`);
      const en = document.getElementById(`input${f.id}End`);
      if (st) st.value = item.startTime || "";
      if (en) en.value = item.endTime || "";
    }
  });
  renderCustomSymptomRows(data.custom);
  onSymptomToggle();
}

// 把表單上的症狀整理成一包資料
function collectSymptomsFromForm() {
  const out = {};
  SYMPTOM_FIELDS.forEach(f => {
    const checked = document.getElementById(`chk${f.id}`).checked;
    if (f.type === "count") {
      const v = document.getElementById(`input${f.id}Count`).value;
      out[f.key] = { checked, count: (checked && hasVal(v)) ? v : null };
    } else {
      out[f.key] = {
        checked,
        startTime: checked ? document.getElementById(`input${f.id}Start`).value : "",
        endTime: checked ? document.getElementById(`input${f.id}End`).value : ""
      };
    }
  });
  // 空白名稱不存；自訂症狀只屬於這個時段
  out.custom = readCustomSymptomRows().filter(it => hasVal(it.name));
  return out;
}

// 症狀紀錄轉成一句話給摘要用
function symptomsRecordText(sym) {
  if (!sym) return "";
  const parts = [];
  SYMPTOM_FIELDS.forEach(f => {
    const item = sym[f.key];
    if (!item || !item.checked) return;
    if (f.type === "count") parts.push(`${f.label}${hasVal(item.count) ? ` ${item.count} 次` : ""}`);
    else parts.push(`${f.label}${(hasVal(item.startTime) || hasVal(item.endTime)) ? ` ${item.startTime || "—"}～${item.endTime || "—"}` : ""}`);
  });
  (sym.custom || []).forEach(it => { if (hasVal(it.name)) parts.push(it.name); });
  return parts.length ? parts.join("、") : "未勾選症狀";
}
// 症狀有沒有任何紀錄
const hasSymptomRecord = (sym) => !!sym && (SYMPTOM_FIELDS.some(f => sym[f.key] && sym[f.key].checked) || (sym.custom || []).some(it => hasVal(it.name)));
function onProcMassagePartToggle(keepValue) {
  const belly = document.querySelector('#procMassagePartsBox input[value="腹部"]');
  const sel = document.getElementById("selectProcMassageGas");
  if (!belly || !sel) return;
  sel.disabled = !belly.checked;
  if (!belly.checked && keepValue !== true) sel.value = "";
}
// 排便有沒有任何紀錄
const hasStoolRecord = (st) => !!st && (hasVal(st.amount) || !!(st.anal && st.anal.checked));
// 勾了肛門刺激才能填量
function onStoolAnalToggle(keepValue) {
  const chk = document.getElementById("chkStoolAnal");
  const amt = document.getElementById("inputStoolAnalAmt");
  if (!chk || !amt) return;
  amt.disabled = !chk.checked;
  if (!chk.checked && keepValue !== true) amt.value = "";
}

// 護理師端目前使用的藥物清單：公版 12 項常規醫囑不再顯示給護理師，
// 只呈現護理師自行「＋ 新增藥物」加入的項目（培雅臨時指定另由 medsPeiyaBox 唯讀顯示）
// CareMasterDB.medicationOrders 本身完全保留，供其他角色頁面使用
const nurseMedicationOrders = () => CareMasterDB.medicationOrders.filter(m => m && (m.addedByNurse || m.addedByPeiya));

// 翻身姿勢統一為「左／右／坐／平」四個值，HTML、demo-data.js、儲存與回填共用同一套文字
// 傳入空字串代表這個時段沒有翻身紀錄 → 四個按鈕都不反白
function setTurnPos(pos) {
  document.querySelectorAll('.turn-pos-btn').forEach(btn => {
    const isActive = (pos && btn.dataset.pos === pos);
    // 注意：這裡是整串覆蓋 className，一定要含 flex-1，不然按鈕會被打回內容寬度、擠成一團——
    // 這個函式在每次切換時段／每次點按鈕都會執行，flex-1 沒寫在這裡，畫面上再怎麼加也沒用
    btn.className = isActive
      ? "flex-1 py-2 rounded-xl bg-honey-600 text-white font-bold warm-card turn-pos-btn"
      : "flex-1 py-2 rounded-xl bg-white border font-bold hover:bg-honey-50 turn-pos-btn";
  });
}

// ================= 水腫：部位複選 + 各自程度（1+～4+，沒有「無」）=================
const EDEMA_PARTS = [
  { key: "leftHand",  suffix: "LH", label: "左手" },
  { key: "rightHand", suffix: "RH", label: "右手" },
  { key: "leftFoot",  suffix: "LF", label: "左腳" },
  { key: "rightFoot", suffix: "RF", label: "右腳" }
];

// 勾選部位才可以選程度；取消勾選時同時清掉程度，避免存到未選部位的值
function onEdemaPartToggle(suffix) {
  const cb = document.getElementById(`chkEdema${suffix}`);
  const sel = document.getElementById(`selectEdema${suffix}`);
  if (!cb || !sel) return;
  sel.disabled = !cb.checked;
  if (!cb.checked) sel.selectedIndex = 0;
}

// 切換時段時先全部清空，再依資料還原被勾選的部位與程度
function restoreEdemaInputs(edema) {
  EDEMA_PARTS.forEach(({ key, suffix }) => {
    const cb = document.getElementById(`chkEdema${suffix}`);
    const sel = document.getElementById(`selectEdema${suffix}`);
    if (!cb || !sel) return;
    const level = edema ? edema[key] : null;
    const picked = hasVal(level);
    cb.checked = picked;
    sel.value = picked ? level : "";   // 沒有紀錄的部位回到 placeholder「請選擇程度」，不預設 1+
    sel.disabled = !picked;
  });
}

// 水腫寫成「左腳 +2、右腳 +1」這樣
function formatEdemaText(edema) {
  const picked = EDEMA_PARTS.filter(({ key }) => hasVal(edema && edema[key]))
    .map(({ key, label }) => `${label} ${edema[key]}`);
  return picked.length ? picked.join("、") : "未勾選部位";
}

// 13. 精神活動：依地點顯示對應的活動複選項
const mentalActivityOptions = {
  "客廳": ["看電視", "玩球", "寫字", "按摩", "聊天"],
  "如廁": [],
  "臥床": ["玩耍", "說話", "ROM"]   // 哼哼聲／淺眠／熟睡已移至獨立的「睡眠」紀錄；ROM 為活動選項，不另建卡片
};

// 換了地點，活動選項重來
function onMentalPlaceChange(place) {
  renderMentalActivities(place, []);
}

// 依地點列出可以勾的精神活動
function renderMentalActivities(place, checkedList) {
  const box = document.getElementById("mentalActivitiesBox");
  const options = mentalActivityOptions[place] || [];
  if (options.length === 0) {
    box.innerHTML = `<p class="text-[11px] text-walnut-400 italic">如廁中，不需選擇活動項目</p>`;
    return;
  }
  box.innerHTML = options.map(opt => `
    <label class="px-2.5 py-1.5 rounded-xl border bg-white cursor-pointer hover:bg-honey-50 transition-colors">
      <input type="checkbox" value="${opt}" ${checkedList.includes(opt) ? 'checked' : ''}> ${opt}
    </label>
  `).join('');
}
