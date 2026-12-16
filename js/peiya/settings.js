/* 培雅端｜照護指引與後台設定
 *
 * 照護指引：新增、編輯、刪除，護理師端只能看。
 * 後台設定：臨時指定、藥物與給藥時間、每天的水和牛奶、牛奶注意事項、病人資料、IV／症狀選項、家屬帳號；每區可收合。
 * 設定存檔後，護理師頁會即時套用新設定。
 */

/* ==================================================================
   0914 會議：照護指引（取代照護規範勾選清單）與後台設定 — 存進 CareShared，同步到護理師端
   ================================================================== */
const pEsc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let carelogConfigVersion = 0;
// 存設定（護理師頁也會讀到），順便跳提示
function saveSharedConfig(msg) {
  CareShared.save();
  carelogConfigVersion = CareShared.savedAt();
  if (msg) showToast(msg);
}

// 列出照護指引
function renderGuideAdmin() {
  const list = CareMasterDB.houseworks || [];
  const box = document.getElementById("guideAdminList");
  const cnt = document.getElementById("guideCount");
  if (cnt) cnt.textContent = `共 ${list.length} 項`;
  if (!box) return;
  box.innerHTML = list.length ? list.map(h => `
    <li class="flex items-start gap-2 p-3 rounded-xl bg-walnut-50 border border-walnut-200">
      <span class="text-honey-600 font-bold">・</span>
      <span class="flex-1 leading-relaxed text-walnut-800">${pEsc(h.task)}</span>
      <button onclick="editGuideAdmin('${escJsAttr(h.id)}')" class="text-walnut-400 hover:text-plum-700" title="編輯"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
      <button onclick="deleteGuideAdmin('${escJsAttr(h.id)}')" class="text-walnut-400 hover:text-red-600" title="刪除"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
    </li>`).join("") : `<li class="text-walnut-400 italic">目前尚無照護指引</li>`;
  safeCreateIcons();
}
// 新增一條照護指引
function addGuideAdmin() {
  const el = document.getElementById("newGuideInput");
  const v = el.value.trim();
  if (!v) { showToast("請輸入照護指引內容"); return; }
  CareMasterDB.houseworks.push({ id: "h" + Date.now(), task: v, done: false });
  el.value = "";
  saveSharedConfig("已新增照護指引，護理師頁面將同步顯示");
  renderGuideAdmin();
}
// 修改一條照護指引
function editGuideAdmin(id) {
  const h = CareMasterDB.houseworks.find(x => x.id === id);
  if (!h) return;
  showAppModal({
    icon: 'pencil', tone: 'plum', title: '編輯照護指引', body: '修改後護理師頁面會同步顯示新的內容',
    withInput: true, inputValue: h.task, inputPlaceholder: h.task, confirmLabel: '儲存', cancelLabel: '取消',
    onConfirm: (val) => {
      if (!val || !val.trim()) { showToast("內容不可空白"); return; }
      h.task = val.trim();
      saveSharedConfig("已更新照護指引");
      renderGuideAdmin();
    }
  });
}
// 刪掉一條照護指引
function deleteGuideAdmin(id) {
  const h = CareMasterDB.houseworks.find(x => x.id === id);
  if (!h) return;
  showAppModal({
    icon: 'trash-2', tone: 'red', title: '確定刪除這項照護指引？', body: h.task,
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.houseworks = CareMasterDB.houseworks.filter(x => x.id !== id);
      saveSharedConfig("已刪除照護指引");
      renderGuideAdmin();
    }
  });
}

// ---- IV 選項 ----
const chipHtml = (label, onDel, onEdit) => `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-plum-50 border border-plum-200 text-plum-800 text-xs font-bold">${onEdit ? `<button onclick="${onEdit}" class="hover:underline" title="改名">${pEsc(label)}</button><button onclick="${onEdit}" class="text-plum-400 hover:text-plum-700" title="改名">${UiIcon.html("pencil", "w-3 h-3")}</button>` : pEsc(label)}<button onclick="${onDel}" class="text-plum-400 hover:text-red-600" title="移除">✕</button></span>`;
// 列出 IV 選項
function renderIvOptions() {
  const box = document.getElementById("ivOptionList");
  if (!box) return;
  const list = CareMasterDB.ivPresetOptions || [];
  box.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full bg-walnut-100 text-walnut-600 text-xs font-bold">其他（公版固定）</span>` +
    list.map((o, i) => chipHtml(o, `removeIvOption(${i})`, `renameIvOption(${i})`)).join("");
  renderSettingBadges();
}
// 新增 IV 選項
function addIvOption() {
  const el = document.getElementById("newIvOption");
  const v = el.value.trim();
  if (!v) return;
  if ((CareMasterDB.ivPresetOptions || []).includes(v) || v === "其他") { showToast("這個選項已經存在"); return; }
  CareMasterDB.ivPresetOptions.push(v);
  el.value = "";
  saveSharedConfig(`已新增 IV 選項【${v}】`);
  renderIvOptions();
}
// 移除 IV 選項（舊紀錄不會動到）
function removeIvOption(i) {
  const v = CareMasterDB.ivPresetOptions[i];
  CareMasterDB.ivPresetOptions.splice(i, 1);
  saveSharedConfig(`已移除 IV 選項【${v}】（舊紀錄不受影響）`);
  renderIvOptions();
}

// 幫 IV 選項改名（舊紀錄保留原本的名稱）
function renameIvOption(i) {
  const old = CareMasterDB.ivPresetOptions[i];
  if (old == null) return;
  showAppModal({
    icon: 'pencil', tone: 'plum', title: '修改 IV 選項名稱', body: '只影響之後的選項，過去的點滴紀錄仍保留原本的名稱',
    withInput: true, inputValue: old, confirmLabel: '儲存', cancelLabel: '取消',
    onConfirm: (val) => {
      const v = (val || "").trim();
      if (!v) { showToast("名稱不可空白"); return; }
      if (v === old) return;
      if (v === "其他" || CareMasterDB.ivPresetOptions.includes(v)) { showToast("這個選項已經存在"); return; }
      const idx = CareMasterDB.ivPresetOptions.indexOf(old);
      if (idx < 0) { showToast("這個選項已經被移除了"); return; }
      CareMasterDB.ivPresetOptions[idx] = v;
      saveSharedConfig(`已把 IV 選項【${old}】改成【${v}】`);
      renderIvOptions();
    }
  });
}

// ---- 症狀項目 ----
function renderSymptomOptions() {
  const box = document.getElementById("symptomOptionList");
  if (!box) return;
  const fixed = ["咳嗽", "打噴嚏", "疼痛", "過度換氣", "噁心", "嘔吐"].map(t => `<span class="inline-flex items-center px-2.5 py-1 rounded-full bg-walnut-100 text-walnut-600 text-xs font-bold">${t}</span>`).join("");
  box.innerHTML = fixed + (CareMasterDB.extraSymptomOptions || []).map((o, i) =>
    chipHtml(`${o.label}（${o.type === "time" ? "起迄時間" : "次數"}）`, `removeSymptomOption(${i})`, `renameSymptomOption(${i})`)).join("");
  renderSettingBadges();
}
// 新增一個症狀選項
function addSymptomOption() {
  const el = document.getElementById("newSymptomLabel");
  const label = el.value.trim();
  const type = document.getElementById("newSymptomType").value;
  if (!label) { showToast("請輸入症狀名稱"); return; }
  if ((CareMasterDB.extraSymptomOptions || []).some(o => o.label === label)) { showToast("這個症狀已經存在"); return; }
  CareMasterDB.extraSymptomOptions.push({ key: "x_" + Date.now(), label, type });
  el.value = "";
  saveSharedConfig(`已新增症狀【${label}】`);
  renderSymptomOptions();
}
// 幫症狀選項改名（舊紀錄跟著新名稱顯示，因為紀錄是用代號存的）
function renameSymptomOption(i) {
  const o = (CareMasterDB.extraSymptomOptions || [])[i];
  if (!o) return;
  showAppModal({
    icon: 'pencil', tone: 'plum', title: '修改症狀名稱', body: `記錄方式（${o.type === "time" ? "起迄時間" : "次數"}）不變`,
    withInput: true, inputValue: o.label, confirmLabel: '儲存', cancelLabel: '取消',
    onConfirm: (val) => {
      const v = (val || "").trim();
      if (!v) { showToast("名稱不可空白"); return; }
      if (v === o.label) return;
      if (CareMasterDB.extraSymptomOptions.some(x => x !== o && x.label === v)) { showToast("這個症狀已經存在"); return; }
      if (!CareMasterDB.extraSymptomOptions.includes(o)) { showToast("這個症狀已經被移除了"); return; }
      const old = o.label;
      o.label = v;
      saveSharedConfig(`已把症狀【${old}】改成【${v}】`);
      renderSymptomOptions();
    }
  });
}
// 移除症狀選項（舊紀錄不會動到）
function removeSymptomOption(i) {
  const o = CareMasterDB.extraSymptomOptions[i];
  CareMasterDB.extraSymptomOptions.splice(i, 1);
  saveSharedConfig(`已移除症狀【${o.label}】（舊紀錄不受影響）`);
  renderSymptomOptions();
}

// ---- 藥物與給藥時間：醫囑的藥和培雅新增的藥放同一張清單，一列一種藥，按「改時間」才展開 ----
const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];
const HOURS24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
// 選了頻率，先幫忙點好常用的給藥時間
const FREQ_DEFAULT_HOURS = { QD: ["09"], QDAC: ["07"], Bid: ["09", "21"], Tid: ["09", "13", "17"], Qid: ["09", "13", "17", "21"] };
const defaultMeds = () => (CareMasterDB.medicationOrders || []).filter(m => m && !m.addedByPeiya);
let newMedHours = [];
let medEditKey = null;   // 正在改時間的那一列：「d0」＝醫囑第 0 個、「p0」＝培雅新增第 0 個

// 畫 24 小時點選格（上午一排、下午一排）；onPick 收到整點字串
function hourPickHtml(selected, onPickJs) {
  const btn = h => `<button type="button" aria-pressed="${selected.includes(h)}" onclick="${onPickJs.replace("%H", h)}">${h}</button>`;
  return `<div class="hour-pick"><span class="hp-lbl">上午</span>${HOURS24.slice(0, 12).map(btn).join("")}<span class="hp-lbl">下午</span>${HOURS24.slice(12).map(btn).join("")}</div>`;
}
// 時間摘要：「09、21 點・每天」
function medTimeText(hours, days) {
  if (!hours || !hours.length) return "還沒指定時間";
  const d = days && days.length ? "星期" + days.map(x => WEEKDAY_LABELS[x]).join("、") : "每天";
  return `${hours.join("、")} 點・${d}`;
}
// 新增藥物表單：打開／收起
function toggleMedAddForm(show) {
  const f = document.getElementById("medAddForm");
  if (!f) return;
  const open = show === undefined ? f.classList.contains("hidden") : show;
  f.classList.toggle("hidden", !open);
  if (open) { onPeiyaMedFreqChange(); document.getElementById("newPeiyaMedName").focus(); }
}
// 新增藥物時，24 個小時的勾選按鈕
function renderNewMedHours() {
  const box = document.getElementById("newPeiyaMedHours");
  if (box) box.innerHTML = hourPickHtml(newMedHours, "toggleNewMedHour('%H')");
}
// 點某個小時：選或取消
function toggleNewMedHour(h) {
  newMedHours = newMedHours.includes(h) ? newMedHours.filter(x => x !== h) : newMedHours.concat(h).sort();
  renderNewMedHours();
}
// 換頻率：Q-h／其他才出現輸入框，常用頻率先點好時間
function onPeiyaMedFreqChange() {
  const v = document.getElementById("newPeiyaMedFreq").value;
  document.getElementById("newPeiyaMedFreqOther").classList.toggle("hidden", !(v === "Q-h" || v === "其他"));
  if (FREQ_DEFAULT_HOURS[v]) newMedHours = FREQ_DEFAULT_HOURS[v].slice();
  renderNewMedHours();
}
// 培雅新增一種藥（護理師那邊會跟著出現）
function addPeiyaMedication() {
  const name = document.getElementById("newPeiyaMedName").value.trim();
  let freq = document.getElementById("newPeiyaMedFreq").value;
  const other = document.getElementById("newPeiyaMedFreqOther").value.trim();
  if (freq === "Q-h" || freq === "其他") freq = other || freq;
  if (!name) { showToast("請輸入藥名"); return; }
  if (!newMedHours.length) { showToast("請至少點選一個給藥時間"); return; }
  CareMasterDB.peiyaMedications.push({ name, freq, hours: newMedHours.slice() });
  document.getElementById("newPeiyaMedName").value = "";
  document.getElementById("newPeiyaMedFreqOther").value = "";
  document.getElementById("newPeiyaMedFreq").value = "QD";
  newMedHours = [];
  toggleMedAddForm(false);
  saveSharedConfig(`已新增藥物【${name}】`);
  renderMedList();
}
// 移除培雅新增的藥，先跳確認
function removePeiyaMedication(i) {
  const m = CareMasterDB.peiyaMedications[i];
  showAppModal({
    icon: 'trash-2', tone: 'red', title: `確定移除【${m.name}】？`, body: '移除後護理師頁面不再顯示這個藥物，已給藥紀錄不受影響',
    confirmLabel: '確定移除', cancelLabel: '取消',
    onConfirm: () => { CareMasterDB.peiyaMedications.splice(i, 1); medEditKey = null; saveSharedConfig(`已移除藥物【${m.name}】`); renderMedList(); }
  });
}
// 醫囑的藥停用（護理師頁不再顯示，已給藥紀錄保留）
function removeDefaultMedication(key) {
  const m = medByKey(key);
  if (!m) return;
  showAppModal({
    icon: 'trash-2', tone: 'red', title: `確定移除【${m.name}】？`, body: '醫師停藥時使用。移除後護理師頁面不再顯示這個藥物，已給藥紀錄不受影響',
    confirmLabel: '確定移除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.medicationOrders = CareMasterDB.medicationOrders.filter(x => x !== m);
      if (m.dbId && /^[0-9a-f-]{36}$/i.test(m.dbId)) (CareMasterDB.removedMedIds = CareMasterDB.removedMedIds || []).push(m.dbId);
      medEditKey = null;
      saveSharedConfig(`已移除藥物【${m.name}】`);
      renderMedList();
    }
  });
}
// 按「完成」：存下這一列改的藥名、頻率
function saveMedEdit(key) {
  const m = medByKey(key);
  if (!m) { medEditKey = null; renderMedList(); return; }
  const nameEl = document.getElementById(`medEditName-${key}`), freqEl = document.getElementById(`medEditFreq-${key}`);
  const name = nameEl ? nameEl.value.trim() : m.name, freq = freqEl ? freqEl.value.trim() : (m.freq || "");
  if (!name) { showToast("藥名不可空白"); return; }
  const changed = name !== m.name || freq !== (m.freq || "");
  m.name = name; m.freq = freq;
  medEditKey = null;
  if (changed) saveSharedConfig(`已更新藥物【${name}】`);
  renderMedList();
}
// 依 key 找到那一種藥
function medByKey(key) {
  const i = Number(key.slice(1));
  return key[0] === "d" ? defaultMeds()[i] : (CareMasterDB.peiyaMedications || [])[i];
}
// 打開／收起某一列的時間編輯
function toggleMedEdit(key) {
  medEditKey = medEditKey === key ? null : key;
  renderMedList();
}
// 改某種藥的給藥時間
function toggleMedHour(key, h) {
  const m = medByKey(key);
  if (!m) return;
  const hours = m.hours || [];
  m.hours = hours.includes(h) ? hours.filter(x => x !== h) : hours.concat(h).sort();
  if (key[0] === "p") saveSharedConfig();
  renderMedList();
}
// 點星期：只在那幾天給藥；都不選＝每天（醫囑的藥才有）
function toggleMedWeekday(key, d) {
  const m = medByKey(key);
  if (!m) return;
  const days = m.weekdays || [];
  m.weekdays = days.includes(d) ? days.filter(x => x !== d) : days.concat(d).sort((a, b) => a - b);
  renderMedList();
}
// 列出全部的藥：一列一種，右邊是時間摘要
function renderMedList() {
  const box = document.getElementById("medAllList");
  if (!box) return;
  const rows = defaultMeds().map((m, i) => ({ m, key: "d" + i, tag: "醫囑" }))
    .concat((CareMasterDB.peiyaMedications || []).map((m, i) => ({ m, key: "p" + i, tag: "培雅新增" })));
  const missing = rows.filter(r => !(r.m.hours || []).length).length;
  setBadge("medBadge", rows.length ? `${rows.length} 種藥${missing ? `・${missing} 種沒指定時間` : ""}` : "還沒有藥", missing ? "warn" : rows.length ? "" : "mute");
  if (!rows.length) { box.innerHTML = `<p class="p-4 text-xs text-walnut-400">還沒有藥物，按右上「新增藥物」</p>`; return; }
  box.innerHTML = rows.map(({ m, key, tag }) => {
    const hours = m.hours || [], days = m.weekdays || [], editing = medEditKey === key, ok = hours.length > 0;
    return `
    <div class="${editing ? "bg-plum-50/40" : "bg-white"}">
      <button type="button" onclick="toggleMedEdit('${key}')" class="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-walnut-50/60">
        <span class="w-2 h-2 rounded-full flex-shrink-0 ${ok ? "bg-plum-500" : "bg-amber-500"}"></span>
        <span class="flex-1 min-w-[8rem] text-sm font-bold text-walnut-800">${pEsc(m.name)} <span class="font-mono text-xs text-walnut-500 font-semibold ml-1">${pEsc(m.freq || "")}</span> <span class="text-[11px] font-bold text-walnut-400 ml-1">${tag}</span></span>
        <span class="text-xs font-bold font-mono ${ok ? "text-plum-700" : "text-amber-700"}">${pEsc(medTimeText(hours, days))}</span>
        <span class="text-xs font-bold text-plum-700 flex items-center gap-0.5">${editing ? "收起" : "改時間"}<i data-lucide="${editing ? "chevron-up" : "chevron-down"}" class="w-3.5 h-3.5"></i></span>
      </button>
      ${editing ? `<div class="px-3 pb-3 space-y-2">
        <div class="flex flex-wrap gap-2">
          <label class="flex-1 min-w-[10rem] text-xs font-bold text-walnut-500">藥名
            <input type="text" id="medEditName-${key}" value="${pEsc(m.name)}" class="w-full mt-0.5 text-xs p-2 bg-white border border-walnut-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-plum-300"></label>
          <label class="w-28 text-xs font-bold text-walnut-500">頻率
            <input type="text" id="medEditFreq-${key}" value="${pEsc(m.freq || "")}" class="w-full mt-0.5 text-xs p-2 bg-white border border-walnut-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-plum-300"></label>
        </div>
        ${hourPickHtml(hours, `toggleMedHour('${key}', '%H')`)}
        ${key[0] === "d" ? `<div class="flex flex-wrap items-center gap-1"><span class="text-xs text-walnut-500 mr-1">只在星期</span>
          ${WEEKDAY_LABELS.map((w, d) => `<button type="button" onclick="toggleMedWeekday('${key}', ${d})" aria-pressed="${days.includes(d)}" class="w-8 py-0.5 rounded text-xs font-bold border ${days.includes(d) ? "bg-plum-600 text-white border-plum-600" : "bg-white text-walnut-500 border-walnut-200"}">${w}</button>`).join("")}
          <span class="text-xs text-walnut-400 ml-1">${days.length ? "" : "（都不選＝每天）"}</span></div>` : ""}
        <div class="flex justify-between items-center">
          <button type="button" onclick="saveMedEdit('${key}')" class="px-3 py-1.5 rounded-lg bg-plum-600 text-white text-xs font-bold">完成</button>
          <button type="button" onclick="${key[0] === "p" ? `removePeiyaMedication(${Number(key.slice(1))})` : `removeDefaultMedication('${key}')`}" class="text-xs font-bold text-walnut-400 hover:text-red-600">移除這個藥</button>
        </div>
      </div>` : ""}
    </div>`;
  }).join("");
  safeCreateIcons();
}
// 舊的函式名稱（別的檔案會呼叫）：都改成重畫整張藥物清單
function renderPeiyaMedList() { renderMedList(); }
function renderDefaultMedTimes() { renderMedList(); }

// 卡片標題右邊的小標籤
function setBadge(id, text, tone) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text || "";
  el.classList.toggle("is-warn", tone === "warn");
  el.classList.toggle("is-mute", tone === "mute");
}

// ---- 每天的水和牛奶（常規）：存在資料庫 option_lists 的 regularPlan，護理師頁和到點提醒都讀這一份 ----
let routineMilk = [];
// 目前的常規設定：登入後從資料庫來；示範模式從每小時紀錄整理出來
function currentRoutinePlan() {
  if (CareMasterDB.regularPlan) return CareMasterDB.regularPlan;
  const water = {}, milk = []; let dm = null, low = null;
  Object.keys(CareMasterDB.hourlyRecords || {}).forEach(h => {
    const r = CareMasterDB.hourlyRecords[h];
    if (r.water && Number(r.water.plan) > 0) water[h] = Number(r.water.plan);
    if (r.milk && r.milk.isRegular) { milk.push(h); dm = r.milk.planDM; low = r.milk.planLowRes; }
  });
  return { water, milk: milk.sort(), milkDM: dm, milkLowRes: low };
}
// 把常規設定套到這一頁的每小時紀錄
function applyRoutinePlan(plan) {
  Object.keys(CareMasterDB.hourlyRecords || {}).forEach(h => {
    const r = CareMasterDB.hourlyRecords[h];
    if (r.water) r.water.plan = Number(plan.water[h]) > 0 ? Number(plan.water[h]) : null;
    if (r.milk) { r.milk.isRegular = plan.milk.includes(h); r.milk.planDM = plan.milkDM; r.milk.planLowRes = plan.milkLowRes; }
  });
}
// 畫常規設定區
function renderRoutinePlan() {
  const grid = document.getElementById("routineWaterGrid");
  if (!grid) return;
  const plan = currentRoutinePlan();
  routineMilk = (plan.milk || []).slice();
  grid.innerHTML = HOURS24.map(h => `
    <label class="flex items-center gap-1 rounded-lg border ${plan.water[h] ? "border-sky-300 bg-sky-50" : "border-walnut-200 bg-white"} px-1.5 py-1">
      <span class="font-mono text-xs font-bold text-walnut-500 w-5">${h}</span>
      <input type="number" inputmode="decimal" min="0" data-hour="${h}" value="${plan.water[h] || ""}" placeholder="－" oninput="this.parentElement.classList.toggle('bg-sky-50', !!this.value)" class="routine-water w-full min-w-0 bg-transparent text-xs font-mono font-bold text-sky-800 text-right focus:outline-none">
    </label>`).join("");
  renderRoutineMilkHours();
  document.getElementById("routineMilkDM").value = plan.milkDM != null ? plan.milkDM : "";
  document.getElementById("routineMilkLowRes").value = plan.milkLowRes != null ? plan.milkLowRes : "";
  const total = Object.values(plan.water).reduce((a, b) => a + Number(b || 0), 0);
  setBadge("routineBadge", `水 ${total} c.c./天・牛奶 ${routineMilk.length} 次`);
}
function renderRoutineMilkHours() {
  const box = document.getElementById("routineMilkHours");
  if (box) box.innerHTML = hourPickHtml(routineMilk, "toggleRoutineMilk('%H')");
}
// 點牛奶時段
function toggleRoutineMilk(h) {
  routineMilk = routineMilk.includes(h) ? routineMilk.filter(x => x !== h) : routineMilk.concat(h).sort();
  renderRoutineMilkHours();
}
// 儲存常規設定（只有培雅能改）
function saveRoutinePlan() {
  const water = {};
  let bad = false;
  document.querySelectorAll(".routine-water").forEach(el => {
    const v = el.value.trim();
    if (!v) return;
    const n = Number(v);
    if (!(n > 0) || n > 2000) bad = true; else water[el.dataset.hour] = n;
  });
  if (bad) { showToast("水量要填 1～2000 之間的數字"); return; }
  const num = id => { const v = document.getElementById(id).value.trim(); return v === "" ? null : Number(v); };
  const dm = num("routineMilkDM"), low = num("routineMilkLowRes");
  if ([dm, low].some(n => n != null && !(n >= 0 && n <= 2000))) { showToast("牛奶量要填 0～2000 之間的數字"); return; }
  const plan = { water, milk: routineMilk.slice(), milkDM: dm, milkLowRes: low };
  CareMasterDB.regularPlan = plan;
  applyRoutinePlan(plan);
  saveSharedConfig(CareModel.loggedIn() ? "已儲存常規水量和牛奶，護理師頁會更新" : "已儲存（示範模式，只存在這台裝置）");
  renderRoutinePlan();
}

// ---- 病人資料（兩邊首頁共用的資料；登入後存資料庫，示範模式只改這次畫面） ----
const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) return ""; const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromLocalInput = (v) => v ? new Date(v).toISOString() : "";
// 存完重畫：設定頁、兩邊首頁
function afterProfileChange(msg) {
  renderProfileEditor();
  renderSettingBadges();
  document.querySelectorAll(".js-patient-name").forEach(el => { if (CareMasterDB.patient && CareMasterDB.patient.name) el.textContent = CareMasterDB.patient.name; });
  if (typeof renderPeiyaDashboard === "function") renderPeiyaDashboard();
  if (msg) showToast(msg);
}
async function profileSave(cloudCall, localApply, msg) {
  if (window.Cloud && Cloud.profile) {
    const ok = await cloudCall(Cloud.profile);
    if (ok) afterProfileChange(msg);
    return ok;
  }
  localApply();
  afterProfileChange(msg + "（示範模式，重新整理後會還原）");
  return true;
}

function renderProfileEditor() {
  if (!document.getElementById("profileEditorCard")) return;
  const p = CareMasterDB.patient || {};
  const val = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v; };
  val("pfName", p.name || "");
  val("pfCareLevel", p.careLevel || "");
  val("pfNextVisit", toLocalInput(p.nextVisitAt));
}
function saveProfileBasics() {
  const name = document.getElementById("pfName").value.trim();
  if (!name) { showToast("病人稱呼不能空白"); return; }
  const f = {
    name,
    careLevel: document.getElementById("pfCareLevel").value.trim(),
    nextVisitAt: fromLocalInput(document.getElementById("pfNextVisit").value)
  };
  // 返診時間改了的話不能填已經過去的時間（沒改就照舊，不擋）
  if (f.nextVisitAt && f.nextVisitAt !== (CareMasterDB.patient || {}).nextVisitAt && new Date(f.nextVisitAt) < new Date()) {
    showToast("返診時間已經過了，請填之後的時間（沒有就清空）");
    return;
  }
  profileSave(c => c.updatePatient(f), () => Object.assign(CareMasterDB.patient, f), "已儲存病人資料");
}
// 病人資料、牛奶備註、選項的小標籤
function renderSettingBadges() {
  const p = CareMasterDB.patient || {};
  const v = p.nextVisitAt ? new Date(p.nextVisitAt) : null;
  setBadge("profileBadge", v && !isNaN(v) ? `返診 ${v.getMonth() + 1}/${v.getDate()}` : "還沒填返診", v && !isNaN(v) ? "" : "mute");
  setBadge("milkNoteBadge", CareMasterDB.milkNote ? "已填寫" : "未填寫", CareMasterDB.milkNote ? "" : "mute");
  setBadge("optionsBadge", `IV ${(CareMasterDB.ivPresetOptions || []).length} 項・症狀 ${6 + (CareMasterDB.extraSymptomOptions || []).length} 項`);
}

// ---- 牛奶備註：顯示在護理師頁的牛奶卡片上 ----
function renderMilkNoteInput() {
  const el = document.getElementById("milkNoteInput");
  if (el && document.activeElement !== el) el.value = CareMasterDB.milkNote || "";
}
function saveMilkNote() {
  const el = document.getElementById("milkNoteInput");
  if (!el) return;
  CareMasterDB.milkNote = el.value.trim();
  saveSharedConfig(CareMasterDB.milkNote ? "已儲存牛奶備註，護理師頁會顯示" : "已清除牛奶備註");
  renderSettingBadges();
}

// 設定相關的分頁第一次打開時跑這個
// 首頁「編輯」→ 跳到後台設定的「病人資料與照護意願」，並閃一下讓人知道在哪裡填
function goEditProfile() {
  switchAdminTab("tab-settings");
  setTimeout(() => {
    const card = document.getElementById("profileEditorCard");
    if (!card) return;
    card.open = true;
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    card.classList.add("ring-4", "ring-plum-300");
    setTimeout(() => card.classList.remove("ring-4", "ring-plum-300"), 2000);
  }, 50);
}

// 「全部打開／全部收起」
function toggleAllSettings() {
  const secs = document.querySelectorAll("#tab-settings details.set-sec");
  const open = [...secs].some(d => !d.open);
  secs.forEach(d => { d.open = open; });
  const b = document.getElementById("setToggleAll");
  if (b) b.textContent = open ? "全部收起" : "全部打開";
}

function initSettingsTabs() {
  carelogConfigVersion = CareShared.savedAt();
  renderPeiyaDashboard();
  renderGuideAdmin();
  renderIvOptions();
  renderSymptomOptions();
  renderNewMedHours();
  renderMedList();
  renderRoutinePlan();
  renderMilkNoteInput();
  renderSettingBadges();
  renderProfileEditor();
  initPeiyaAssignForm();
  const modeNote = document.getElementById("settingsModeNote");
  if (modeNote) modeNote.textContent = CareModel.loggedIn()
    ? "這裡的設定存在資料庫，護理師頁會即時更新。"
    : "這裡的設定會同步到護理師頁面。目前是示範模式，設定只存在這台裝置的瀏覽器。";
  renderOverviewVitals();
}
