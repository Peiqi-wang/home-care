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

// ---- 病人資料與照護意願（兩邊首頁共用的資料；登入後存資料庫，示範模式只改這次畫面） ----
let pfPrefsDraft = null;   // 照護偏好編輯中的暫存，按「儲存病人資料」才寫入
const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) return ""; const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const fromLocalInput = (v) => v ? new Date(v).toISOString() : "";
// 存完重畫：設定頁、兩邊首頁
function afterProfileChange(msg) {
  renderProfileEditor(true);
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

function renderProfileEditor(resetDraft) {
  if (!document.getElementById("profileEditorCard")) return;
  const p = CareMasterDB.patient || {};
  const val = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v; };
  val("pfCareLevel", p.careLevel || "");
  val("pfNextVisit", toLocalInput(p.nextVisitAt));
  const ad = document.getElementById("pfAdSigned");
  if (ad) ad.checked = !!p.adSigned;
  val("pfAdSignedOn", p.adSignedOn || "");
  const adOn = document.getElementById("pfAdSignedOn");
  if (adOn) adOn.disabled = !p.adSigned;
  if (resetDraft || !pfPrefsDraft) pfPrefsDraft = (p.preferences || []).slice();
  renderProfilePrefs();

  const members = CareMasterDB.familyMembers || [];
  document.getElementById("pfMemberList").innerHTML = members.length ? members.map(m => `
    <div class="flex flex-wrap items-center gap-2 p-2 rounded-xl bg-walnut-50 border border-walnut-100">
      <span class="font-bold text-walnut-800 min-w-[5rem]">${pEsc(m.name || "家屬")}</span>
      <input type="text" value="${pEsc(m.relation)}" placeholder="關係（例如：兒子）" class="w-32 min-w-0 p-1.5 border border-walnut-200 rounded-lg bg-white"
        onchange="saveProfileMember('${pEsc(m.id)}', this.value, null)">
      <label class="flex items-center gap-1 font-bold text-walnut-600"><input type="radio" name="pfPrimary" ${m.isPrimary ? "checked" : ""} class="accent-plum-600"
        onchange="saveProfileMember('${pEsc(m.id)}', null, true)"> 主要聯絡人</label>
    </div>`).join("") : `<p class="text-walnut-400">還沒有家屬帳號。家屬註冊後，到 Supabase 把角色設成 family 並加到病人底下，就會出現在這裡。</p>`;

  const mem = CareMasterDB.familyMemories || [];
  document.getElementById("pfMemoryList").innerHTML = mem.length ? mem.map(m => `
    <div class="flex items-start gap-2 p-2 rounded-xl bg-walnut-50 border border-walnut-100">
      <span class="font-bold text-walnut-600 flex-shrink-0">${pEsc(m.relation || "家屬")}</span>
      <span class="flex-1 min-w-0 text-walnut-700">${pEsc(m.body)}</span>
      <button type="button" onclick="deleteProfileMemory('${pEsc(m.id)}')" class="text-red-500 font-bold flex-shrink-0" aria-label="刪除">✕</button>
    </div>`).join("") : `<p class="text-walnut-400">還沒有家屬回憶</p>`;

  const dec = (CareMasterDB.careDecisions || []).slice().sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt)));
  document.getElementById("pfDecisionList").innerHTML = dec.length ? dec.map(d => `
    <div class="flex items-start gap-2 p-2 rounded-xl bg-walnut-50 border border-walnut-100">
      <div class="flex-1 min-w-0 space-y-0.5">
        <p class="font-bold text-walnut-800">${pEsc(CareModel.fmtDateTime(d.decidedAt))}・${pEsc(d.topic)}</p>
        ${d.result ? `<p class="text-walnut-600">結果：${pEsc(d.result)}</p>` : ""}${d.basis ? `<p class="text-walnut-500">依據：${pEsc(d.basis)}</p>` : ""}
      </div>
      <button type="button" onclick="deleteProfileDecision('${pEsc(d.id)}')" class="text-red-500 font-bold flex-shrink-0" aria-label="刪除">✕</button>
    </div>`).join("") : `<p class="text-walnut-400">還沒有決策紀錄</p>`;
  if (!document.getElementById("pfDecAt").value) document.getElementById("pfDecAt").value = toLocalInput(new Date().toISOString());
}
function renderProfilePrefs() {
  const box = document.getElementById("pfPrefList");
  if (!box) return;
  box.innerHTML = (pfPrefsDraft || []).length ? pfPrefsDraft.map((t, i) => `
    <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">${pEsc(t)}
      <button type="button" onclick="removeProfilePref(${i})" class="text-emerald-600 hover:text-red-500" aria-label="移除">✕</button></span>`).join("")
    : `<span class="text-walnut-400">還沒有照護偏好</span>`;
}
function addProfilePref() {
  const el = document.getElementById("pfNewPref");
  const v = el.value.trim();
  if (!v) return;
  pfPrefsDraft.push(v); el.value = "";
  renderProfilePrefs();
  showToast("已加入，按「儲存病人資料」才會存起來");
}
function removeProfilePref(i) { pfPrefsDraft.splice(i, 1); renderProfilePrefs(); }
function saveProfileBasics() {
  const f = {
    careLevel: document.getElementById("pfCareLevel").value.trim(),
    nextVisitAt: fromLocalInput(document.getElementById("pfNextVisit").value),
    adSigned: document.getElementById("pfAdSigned").checked,
    adSignedOn: document.getElementById("pfAdSignedOn").value,
    preferences: (pfPrefsDraft || []).slice()
  };
  if (f.adSigned && !f.adSignedOn) { showToast("請選擇預立醫療決定書的簽署日期"); return; }
  profileSave(c => c.updatePatient(f), () => Object.assign(CareMasterDB.patient, f, { adSignedOn: f.adSigned ? f.adSignedOn : "" }), "已儲存病人資料");
}
function saveProfileMember(id, relation, isPrimary) {
  const m = (CareMasterDB.familyMembers || []).find(x => x.id === id);
  if (!m) return;
  const f = { relation: relation === null ? m.relation : relation.trim(), isPrimary: isPrimary === null ? m.isPrimary : true };
  profileSave(c => c.updateMember(id, f), () => {
    if (f.isPrimary) CareMasterDB.familyMembers.forEach(x => { x.isPrimary = x.id === id; });
    m.relation = f.relation;
  }, "已更新家庭成員");
}
function addProfileMemory() {
  const relation = document.getElementById("pfMemRelation").value.trim();
  const body = document.getElementById("pfMemBody").value.trim();
  if (!body) { showToast("請輸入回憶內容"); return; }
  profileSave(c => c.addMemory({ relation, body }), () => {
    (CareMasterDB.familyMemories = CareMasterDB.familyMemories || []).push({ id: "mem" + Date.now(), relation, body });
  }, "已新增家屬回憶").then(ok => { if (ok) { document.getElementById("pfMemRelation").value = ""; document.getElementById("pfMemBody").value = ""; } });
}
function deleteProfileMemory(id) {
  showAppModal({
    icon: "🗑️", tone: "red", title: "刪除這則家屬回憶？", body: "刪除後兩邊首頁都不會再顯示。",
    confirmLabel: "刪除", cancelLabel: "取消",
    onConfirm: () => profileSave(c => c.deleteMemory(id), () => {
      CareMasterDB.familyMemories = (CareMasterDB.familyMemories || []).filter(m => m.id !== id);
    }, "已刪除家屬回憶")
  });
}
function addProfileDecision() {
  const d = {
    decidedAt: fromLocalInput(document.getElementById("pfDecAt").value) || new Date().toISOString(),
    topic: document.getElementById("pfDecTopic").value.trim(),
    result: document.getElementById("pfDecResult").value.trim(),
    basis: document.getElementById("pfDecBasis").value.trim()
  };
  if (!d.topic) { showToast("請輸入議題"); return; }
  profileSave(c => c.addDecision(d), () => {
    (CareMasterDB.careDecisions = CareMasterDB.careDecisions || []).push(Object.assign({ id: "dec" + Date.now(), readBy: [] }, d));
  }, "已新增決策紀錄").then(ok => { if (ok) ["pfDecTopic", "pfDecResult", "pfDecBasis"].forEach(id => { document.getElementById(id).value = ""; }); });
}
function deleteProfileDecision(id) {
  showAppModal({
    icon: "🗑️", tone: "red", title: "刪除這筆決策紀錄？", body: "家屬的已讀紀錄也會一起刪除。",
    confirmLabel: "刪除", cancelLabel: "取消",
    onConfirm: () => profileSave(c => c.deleteDecision(id), () => {
      CareMasterDB.careDecisions = (CareMasterDB.careDecisions || []).filter(x => x.id !== id);
    }, "已刪除決策紀錄")
  });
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

// 設定相關的分頁第一次打開時跑這個
// 首頁「編輯」→ 跳到後台設定的「病人資料與照護意願」，並閃一下讓人知道在哪裡填
function goEditProfile() {
  switchAdminTab("tab-settings");
  setTimeout(() => {
    const card = document.getElementById("profileEditorCard");
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    card.classList.add("ring-4", "ring-plum-300");
    setTimeout(() => card.classList.remove("ring-4", "ring-plum-300"), 2000);
  }, 50);
}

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
  renderProfileEditor();
  initPeiyaAssignForm();
  const modeNote = document.getElementById("settingsModeNote");
  if (modeNote) modeNote.textContent = CareModel.loggedIn()
    ? "這裡的設定存在資料庫，護理師頁會即時更新。"
    : "這裡的設定會同步到護理師頁面。目前是示範模式，設定只存在這台裝置的瀏覽器。";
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
