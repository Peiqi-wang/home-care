/* 培雅端｜照護指引與後台設定
 *
 * 照護指引：新增、編輯、刪除，護理師端只能看。
 * 後台設定：IV 點滴選項、額外症狀項目、培雅設定的藥物與給藥時間、各照護項目的分類。
 * 設定存檔後，「護理紀錄」分頁裡嵌入的護理師頁面會自動重新載入，套用新設定。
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
      <button onclick="editGuideAdmin('${h.id}')" class="text-walnut-400 hover:text-plum-700" title="編輯"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
      <button onclick="deleteGuideAdmin('${h.id}')" class="text-walnut-400 hover:text-red-600" title="刪除"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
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
    icon: '✏️', tone: 'plum', title: '編輯照護指引', body: '修改後護理師頁面會同步顯示新的內容',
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
    icon: '🗑️', tone: 'red', title: '確定刪除這項照護指引？', body: h.task,
    confirmLabel: '確定刪除', cancelLabel: '取消',
    onConfirm: () => {
      CareMasterDB.houseworks = CareMasterDB.houseworks.filter(x => x.id !== id);
      saveSharedConfig("已刪除照護指引");
      renderGuideAdmin();
    }
  });
}

// ---- IV 選項 ----
const chipHtml = (label, onDel) => `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-plum-50 border border-plum-200 text-plum-800 text-xs font-bold">${pEsc(label)}<button onclick="${onDel}" class="text-plum-400 hover:text-red-600" title="移除">✕</button></span>`;
// 列出 IV 選項
function renderIvOptions() {
  const box = document.getElementById("ivOptionList");
  if (!box) return;
  const list = CareMasterDB.ivPresetOptions || [];
  box.innerHTML = `<span class="inline-flex items-center px-2.5 py-1 rounded-full bg-walnut-100 text-walnut-600 text-xs font-bold">其他（公版固定）</span>` +
    list.map((o, i) => chipHtml(o, `removeIvOption(${i})`)).join("");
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

// ---- 症狀項目 ----
function renderSymptomOptions() {
  const box = document.getElementById("symptomOptionList");
  if (!box) return;
  const fixed = ["咳嗽", "打噴嚏", "疼痛", "過度換氣", "噁心", "嘔吐"].map(t => `<span class="inline-flex items-center px-2.5 py-1 rounded-full bg-walnut-100 text-walnut-600 text-xs font-bold">${t}</span>`).join("");
  box.innerHTML = fixed + (CareMasterDB.extraSymptomOptions || []).map((o, i) =>
    chipHtml(`${o.label}（${o.type === "time" ? "起迄時間" : "次數"}）`, `removeSymptomOption(${i})`)).join("");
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
// 移除症狀選項（舊紀錄不會動到）
function removeSymptomOption(i) {
  const o = CareMasterDB.extraSymptomOptions[i];
  CareMasterDB.extraSymptomOptions.splice(i, 1);
  saveSharedConfig(`已移除症狀【${o.label}】（舊紀錄不受影響）`);
  renderSymptomOptions();
}

// ---- 藥物與給藥時間 ----
let newMedHours = [];
// 新增藥物時，24 個小時的勾選按鈕
function renderNewMedHours() {
  const box = document.getElementById("newPeiyaMedHours");
  if (!box) return;
  box.innerHTML = Array.from({ length: 24 }, (_, i) => {
    const h = String(i).padStart(2, "0");
    const on = newMedHours.includes(h);
    return `<button type="button" onclick="toggleNewMedHour('${h}')" class="py-1 rounded-md text-xs font-mono font-bold border ${on ? "bg-plum-600 text-white border-plum-600" : "bg-white text-walnut-600 border-walnut-200 hover:border-plum-300"}">${h}</button>`;
  }).join("");
}
// 點某個小時：選或取消
function toggleNewMedHour(h) {
  newMedHours = newMedHours.includes(h) ? newMedHours.filter(x => x !== h) : newMedHours.concat(h).sort();
  renderNewMedHours();
}
// 頻率選「其他」才出現輸入框
function onPeiyaMedFreqChange() {
  const v = document.getElementById("newPeiyaMedFreq").value;
  document.getElementById("newPeiyaMedFreqOther").classList.toggle("hidden", !(v === "Q-h" || v === "其他"));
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
  newMedHours = [];
  saveSharedConfig(`已新增藥物【${name}】`);
  renderNewMedHours();
  renderPeiyaMedList();
}
// 改某種藥的給藥時間
function togglePeiyaMedHour(i, h) {
  const m = CareMasterDB.peiyaMedications[i];
  if (!m) return;
  m.hours = m.hours.includes(h) ? m.hours.filter(x => x !== h) : m.hours.concat(h).sort();
  saveSharedConfig();
  renderPeiyaMedList();
}
// 移除某種藥，先跳確認
function removePeiyaMedication(i) {
  const m = CareMasterDB.peiyaMedications[i];
  showAppModal({
    icon: '🗑️', tone: 'red', title: `確定移除【${m.name}】？`, body: '移除後護理師頁面不再顯示這個藥物，已給藥紀錄不受影響',
    confirmLabel: '確定移除', cancelLabel: '取消',
    onConfirm: () => { CareMasterDB.peiyaMedications.splice(i, 1); saveSharedConfig(`已移除藥物【${m.name}】`); renderPeiyaMedList(); }
  });
}
// 列出培雅設定的藥
function renderPeiyaMedList() {
  const box = document.getElementById("peiyaMedList");
  if (!box) return;
  const list = CareMasterDB.peiyaMedications || [];
  box.innerHTML = list.length ? list.map((m, i) => `
    <div class="rounded-xl border border-walnut-200 bg-walnut-50/60 p-3">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-bold text-walnut-800">${pEsc(m.name)} <span class="font-mono text-xs text-walnut-500 ml-1">${pEsc(m.freq)}</span></p>
        <button onclick="removePeiyaMedication(${i})" class="text-xs font-bold text-walnut-400 hover:text-red-600">移除</button>
      </div>
      <div class="grid grid-cols-8 sm:grid-cols-12 lg:grid-cols-24 gap-1 mt-2">
        ${Array.from({ length: 24 }, (_, k) => { const h = String(k).padStart(2, "0"); const on = m.hours.includes(h);
          return `<button type="button" onclick="togglePeiyaMedHour(${i}, '${h}')" class="py-0.5 rounded text-xs font-mono font-bold border ${on ? "bg-plum-600 text-white border-plum-600" : "bg-white text-walnut-400 border-walnut-200"}">${h}</button>`; }).join("")}
      </div>
    </div>`).join("") : `<p class="text-xs text-walnut-400 italic">目前沒有培雅設定的藥物</p>`;
}

// ---- 預設藥物的給藥時間（培雅指定） ----
const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];
const defaultMeds = () => (CareMasterDB.medicationOrders || []).filter(m => m && !m.addedByPeiya);

function renderDefaultMedTimes() {
  const box = document.getElementById("defaultMedTimeList");
  if (!box) return;
  const list = defaultMeds();
  box.innerHTML = list.length ? list.map((m, i) => {
    const hours = m.hours || [], days = m.weekdays || [];
    return `
    <div class="rounded-xl border ${hours.length ? "border-plum-200 bg-plum-50/40" : "border-walnut-200 bg-walnut-50/60"} p-3">
      <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p class="text-xs font-bold text-walnut-800">${pEsc(m.name)} <span class="font-mono text-xs text-walnut-500 ml-1">${pEsc(m.freq || "")}</span></p>
        <span class="text-xs font-bold ${hours.length ? "text-plum-700" : "text-walnut-400"}">${hours.length ? "已指定時間" : "未指定時間"}</span>
      </div>
      <div class="grid grid-cols-8 sm:grid-cols-12 lg:grid-cols-24 gap-1 mt-2">
        ${Array.from({ length: 24 }, (_, k) => { const h = String(k).padStart(2, "0"); const on = hours.includes(h);
          return `<button type="button" onclick="toggleDefaultMedHour(${i}, '${h}')" aria-pressed="${on}" class="py-0.5 rounded text-xs font-mono font-bold border ${on ? "bg-plum-600 text-white border-plum-600" : "bg-white text-walnut-400 border-walnut-200"}">${h}</button>`; }).join("")}
      </div>
      <div class="flex flex-wrap items-center gap-1 mt-2">
        <span class="text-xs text-walnut-500 mr-1">星期</span>
        ${WEEKDAY_LABELS.map((w, d) => { const on = days.includes(d);
          return `<button type="button" onclick="toggleDefaultMedWeekday(${i}, ${d})" aria-pressed="${on}" class="w-8 py-0.5 rounded text-xs font-bold border ${on ? "bg-plum-600 text-white border-plum-600" : "bg-white text-walnut-400 border-walnut-200"}">${w}</button>`; }).join("")}
        <span class="text-xs text-walnut-400 ml-1">${days.length ? "" : "（每天）"}</span>
      </div>
    </div>`; }).join("") : `<p class="text-xs text-walnut-400 italic">目前沒有預設藥物</p>`;
}
// 點某個整點：指定／取消給藥時間
function toggleDefaultMedHour(i, h) {
  const m = defaultMeds()[i];
  if (!m) return;
  const hours = m.hours || [];
  m.hours = hours.includes(h) ? hours.filter(x => x !== h) : hours.concat(h).sort();
  renderDefaultMedTimes();
  showToast(`【${m.name}】給藥時間：${m.hours.length ? m.hours.join("、") + " 點" : "未指定"}`);
}
// 點星期：只在那幾天給藥；都不選＝每天
function toggleDefaultMedWeekday(i, d) {
  const m = defaultMeds()[i];
  if (!m) return;
  const days = m.weekdays || [];
  m.weekdays = days.includes(d) ? days.filter(x => x !== d) : days.concat(d).sort((a, b) => a - b);
  renderDefaultMedTimes();
  showToast(`【${m.name}】${m.weekdays.length ? "只在星期" + m.weekdays.map(x => WEEKDAY_LABELS[x]).join("、") : "每天"}給藥`);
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
}

// ---- 照護項目歸類 ----
const CARE_ITEMS_FOR_CATEGORY = [
  ["water", "💧 水", "intake"], ["milk", "🥛 牛奶", "intake"], ["iv", "💉 IV 點滴", "intake"], ["meds", "💊 藥物／INHL", "meds"],
  ["sugar", "🩸 血糖／胰島素", "sugar"], ["vitals", "❤️ 生命徵象", "vitals"], ["urine", "🚽 排尿", "output"], ["stool", "💩 排便與排氣", "output"],
  ["drain", "🧪 引流", "output"], ["turn", "🔄 翻身", "care"], ["clean", "🧼 身體清潔", "care"], ["wounds", "🩹 傷口換藥", "care"],
  ["mental", "🧠 精神活動", "mental"], ["sleep", "🛏️ 睡眠", "sleep"], ["belly", "👐 按摩", "care"], ["procMassage", "🤲 處置按摩", "care"],
  ["edema", "🦶 四肢水腫", "care"], ["chest", "🫁 胸腔治療", "care"], ["symptoms", "🤒 症狀", "symptoms"], ["note", "📝 備註（其他）", "note"]
];
const CATEGORY_CHOICES = [
  ["meds", "💊 給藥"], ["intake", "🥛 水跟牛奶"], ["vitals", "❤️ 生命徵象"], ["output", "🚽 排泄引流"], ["sleep", "🛏️ 睡眠"],
  ["mental", "🧠 精神狀態"], ["care", "🧼 身體日常"], ["note", "📝 備註"], ["none", "只在「全部照護項目」"]
];
// 照護項目要歸在哪個分類，可以在這裡改
function renderCategoryEditor() {
  const box = document.getElementById("categoryEditGrid");
  if (!box) return;
  const ov = CareMasterDB.itemCategoryOverrides || {};
  const buttonCats = CATEGORY_CHOICES.map(c => c[0]);
  box.innerHTML = CARE_ITEMS_FOR_CATEGORY.map(([key, label, def]) => {
    const cur = ov[key] || (buttonCats.includes(def) ? def : "none");
    return `<label class="flex items-center justify-between gap-2 p-2 rounded-xl border border-walnut-200 bg-walnut-50/60">
      <span class="font-bold text-walnut-700 min-w-0">${label}</span>
      <select data-cat-key="${key}" class="min-w-0 max-w-[60%] text-xs p-1 border border-walnut-200 rounded-lg bg-white font-bold">
        ${CATEGORY_CHOICES.map(([v, t]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${t}</option>`).join("")}
      </select>
    </label>`;
  }).join("");
}
// 存分類設定
function saveItemCategories() {
  const out = {};
  document.querySelectorAll("#categoryEditGrid select[data-cat-key]").forEach(sel => { out[sel.dataset.catKey] = sel.value; });
  CareMasterDB.itemCategoryOverrides = out;
  saveSharedConfig("已儲存照護項目歸類，護理師頁面重新整理後生效");
}
// 分類恢復預設
function resetItemCategories() {
  CareMasterDB.itemCategoryOverrides = {};
  saveSharedConfig("已恢復預設歸類");
  renderCategoryEditor();
}

// 設定相關的分頁第一次打開時跑這個
function initSettingsTabs() {
  carelogConfigVersion = CareShared.savedAt();
  renderPeiyaDashboard();
  // 側欄緊貼頂部狀態列下方（狀態列高度會因換行而變）
  const setHdr = () => { const h = document.querySelector("body > header"); if (h) document.documentElement.style.setProperty("--hdr", Math.round(h.getBoundingClientRect().height) + "px"); };
  setHdr();
  window.addEventListener("resize", setHdr);
  renderGuideAdmin();
  renderIvOptions();
  renderSymptomOptions();
  renderNewMedHours();
  renderPeiyaMedList();
  renderDefaultMedTimes();
  renderMilkNoteInput();
  renderCategoryEditor();
  renderOverviewVitals();
}

// 後台設定改過之後，再切到「護理紀錄」時重新載入內嵌的護理師頁面，讓新設定生效
let carelogFrameVersion = CareShared.savedAt();
// 設定改過的話，嵌在裡面的護理紀錄頁重新載入
function reloadCarelogIfConfigChanged() {
  const f = document.getElementById("carelogFrame");
  const v = CareShared.savedAt();
  if (f && v !== carelogFrameVersion) { carelogFrameVersion = v; f.src = "nurse.html?admin=1&v=" + v; }
}
