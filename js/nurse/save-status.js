/* 護理師端｜每張卡片的「已儲存／未儲存」提示
 *
 * 只管畫面：改了欄位但還沒按儲存，卡片會提示「尚未儲存」；存了就顯示最後由誰、幾點存的。
 * 卡片下方的一行摘要文字也在這裡產生。不會改動任何照護資料。
 */

// ===== 各卡片摘要文字：一律由資料重建 =====
// 原則：顯示某一項紀錄時，只能使用「該項自己的 execTime / operator」
//       舊資料若沒有 metadata，顯示「未紀錄」，不得複製其他項目的執行人員
function metaText(meta) {
  if (!meta || (!meta.execTime && !meta.operator)) return "未紀錄";
  return `${meta.execTime || "未紀錄"} ${meta.operator || "未紀錄"}`;
}

// 卡片下方的摘要：有紀錄顯示內容，沒有顯示提示字
function setSummary(id, savedHtml, hasRecord, emptyText) {
  const el = document.getElementById(id);
  if (!el) return;
  if (hasRecord) el.innerHTML = savedHtml;
  else el.textContent = emptyText;   // 沒有紀錄就還原成預設說明文字，不留上一時段的結果
}

// ================= 儲存狀態提示（純畫面 UI，不寫入任何照護資料） =================
// 原則：只讀取每筆紀錄「已經存在」的 execTime／operator 來顯示，
//       絕不產生新的時間或護理師，也不寫入 CareMasterDB／history
//       「尚未儲存」只是前端暫時狀態，切換時段即消失，不會被保存

// 儲存用 itemKey → 卡片上的 data-item-key（兩者只有這一個不同）
const SAVE_STATE_CARD_KEY = {};   // 目前所有 itemKey 與卡片 data-item-key 一致

// 儲存用 itemKey → 這筆紀錄的資料物件（只讀 execTime／operator）
const SAVE_STATE_META = {
  water:  r => r.water,     milk:   r => r.milk,     iv:    r => r.iv,
  meds:   r => r.meds,      sugar:  r => r.glucose,  vitals:r => r.vitals,
  urine:  r => r.urine,     stool:  r => r.stool,    drain: r => r.drainage,
  turn:   r => r.turn,      clean:  r => r.clean,    wounds:r => r.wounds,
  mental: r => r.mental,    belly:  r => r.belly,     edema: r => r.edema,
  procMassage: r => r.procMassage,
  chest:  r => r.chest,     sleep:  r => r.sleep,     symptoms: r => r.symptoms,
  note:   r => r.noteMeta
};
const SAVE_STATE_KEYS = Object.keys(SAVE_STATE_META);

// 目前畫面上被修改、但還沒按下該卡片「儲存」的項目（僅存在於前端）
const dirtyItems = new Set();

// 取得（必要時建立）卡片上的狀態列；掛在標題／摘要下方，權重低於項目名稱與儲存按鈕
function getSaveStateBox(itemKey) {
  const cardKey = SAVE_STATE_CARD_KEY[itemKey] || itemKey;
  const card = document.querySelector(`.card-item[data-item-key="${cardKey}"]`);
  if (!card) return null;
  let box = card.querySelector(".item-save-state");
  if (!box) {
    const summary = card.querySelector('p[id$="Status"]');
    if (!summary) return null;
    box = document.createElement("span");
    box.className = "item-save-state";
    summary.insertAdjacentElement("afterend", box);
  }
  return box;
}

// 依「該筆紀錄目前真正保存的 execTime／operator」顯示狀態；沒有紀錄就不顯示已儲存
function renderItemSaveStatus(itemKey) {
  const box = getSaveStateBox(itemKey);
  if (!box) return;
  if (dirtyItems.has(itemKey)) {
    box.className = "item-save-state inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5";
    box.textContent = "● 尚未儲存";
    return;
  }
  const rec = CareMasterDB.hourlyRecords[activeHour];
  const meta = rec ? SAVE_STATE_META[itemKey](rec) : null;
  if (meta && meta.execTime && meta.operator) {
    box.className = "item-save-state inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5";
    box.textContent = `✓ 已儲存 ${meta.execTime}｜${meta.operator}`;
  } else {
    box.className = "item-save-state hidden";
    box.textContent = "";
  }
}

// 標記這張卡片改過還沒存
function markItemDirty(itemKey) {
  if (!SAVE_STATE_META[itemKey]) return;
  dirtyItems.add(itemKey);
  renderItemSaveStatus(itemKey);
}

// 存好了，拿掉未儲存標記
function clearItemDirty(itemKey) {
  dirtyItems.delete(itemKey);
  renderItemSaveStatus(itemKey);
}

// 切換時段時重畫：先清掉上一個時段的暫時狀態（不寫入任何資料），再依實際紀錄顯示
function renderAllItemSaveStatus() {
  dirtyItems.clear();
  SAVE_STATE_KEYS.forEach(renderItemSaveStatus);
}

// 監看使用者編輯（事件代理，只監聽真實使用者操作；程式回填欄位不會觸發 input／change）
function initSaveStateWatchers() {
  // 卡片會在「目前需執行」與「其他照護項目」兩區之間搬移，兩區都要監看
  const lists = ["careItemsList", "otherItemsList"].map(id => document.getElementById(id)).filter(Boolean);
  if (!lists.length) return;
  // 只要卡片裡有東西被改，就標記未儲存
  const onEdit = (e) => {
    const card = e.target.closest(".card-item[data-item-key]");
    if (!card) return;
    const cardKey = card.dataset.itemKey;
    const itemKey = SAVE_STATE_KEYS.find(k => (SAVE_STATE_CARD_KEY[k] || k) === cardKey);
    if (itemKey) markItemDirty(itemKey);
  };
  lists.forEach(list => {
    list.addEventListener("input", onEdit);
    list.addEventListener("change", onEdit);
    // 按鈕型選項（例如翻身姿勢）不會觸發 input／change，另外以點擊判斷
    list.addEventListener("click", (e) => {
      if (e.target.closest(".turn-pos-btn")) onEdit(e);
    });
  });
}

// 更新每張卡片下方的摘要
function renderItemSummaries(rec) {
  const b = (t) => `<b class="text-walnut-900">${t}</b>`;

  setSummary("ivSummaryStatus",
    `${b(`已給藥：${rec.iv.type}`)} (${metaText(rec.iv)})`,
    hasVal(rec.iv.type) || hasVal(rec.iv.custom) || hasVal(rec.iv.ml),
    "請填寫點滴內容與輸液量");

  setSummary("medsSummaryStatus",
    `${b(`已執行 ${(rec.meds.items || []).length} 項`)} (${metaText(rec.meds)})`,
    Array.isArray(rec.meds.items) && rec.meds.items.length > 0,
    "可由下方「＋ 新增藥物」新增後勾選紀錄");

  setSummary("sugarSummaryStatus",
    `${b(`血糖: ${rec.glucose.sugar} mg/dL ｜ 胰島素: ${rec.glucose.insulin || "—"}`)} (${metaText(rec.glucose)})`,
    hasVal(rec.glucose.sugar) || hasVal(rec.glucose.insulin),
    "培雅指定測量提醒");

  setSummary("vitalsSummaryStatus",
    `${b(`BP ${rec.vitals.bp}, HR ${rec.vitals.hr}, BT ${rec.vitals.bt}°C, RR ${rec.vitals.rr}, SpO₂ ${rec.vitals.spo2}`)} (${metaText(rec.vitals)})`,
    ["bp","hr","bt","rr","spo2"].some(f => hasVal(rec.vitals[f])),
    "非每小時強制測量，可隨時輸入");

  setSummary("urineSummaryStatus",
    `${b(`排尿: ${rec.urine.amount} c.c. (${rec.urine.color || "未選"}／沉澱 ${rec.urine.sediment || "未選"})${rec.urine.custom ? "／" + rec.urine.custom : ""}`)} (${metaText(rec.urine)})`,
    hasVal(rec.urine.amount),
    "尿量＋時間、顏色（深黃／黃／淡黃）、沈澱物（無／少／多）、其他");

  setSummary("stoolSummaryStatus",
    `${b(`排便: ${rec.stool.amount} (性質 ${rec.stool.nature || "未選"}／排氣 ${rec.stool.gas || "未選"})${rec.stool.custom ? "／" + rec.stool.custom : ""}${stoolMassageText(rec.stool)}`)} (${metaText(rec.stool)})`,
    hasVal(rec.stool.amount),
    "便量＋時間、性質（稀／糊／軟／硬）、排氣量（一點／少／中／多）、其他");

  setSummary("drainSummaryStatus",
    `${b(drainRecordText(rec.drainage))} (${metaText(rec.drainage)})`,
    hasDrainRecord(rec.drainage),
    "記錄部位、引流量（如 Anal 5）、胃液引流與 PTCD");

  setSummary("turnSummaryStatus",
    `${b(`翻身姿勢：${rec.turn.position}`)} (${metaText(rec.turn)})`,
    hasVal(rec.turn.execTime),
    "保存執行時間戳記");

  setSummary("cleanSummaryStatus",
    `${b((rec.clean.items || []).join("、"))} (${metaText(rec.clean)})`,
    Array.isArray(rec.clean.items) && rec.clean.items.length > 0,
    "洗澡、洗頭、洗臉、乳液、Mouth/NG/PP care、口腔按摩");

  // 傷口：這個時段若有換藥紀錄就顯示該筆，否則沿用 renderWoundsList() 的追蹤數量文字
  if (Array.isArray(rec.wounds.items) && rec.wounds.items.length > 0) {
    document.getElementById("woundSummaryStatus").innerHTML =
      `${b(`已換藥 ${rec.wounds.items.length} 處`)} (${metaText(rec.wounds)})`;
  }

  setSummary("mentalSummaryStatus",
    `${b(mentalRecordText(rec.mental))} (${metaText(rec.mental)})`,
    hasVal(rec.mental.place) && hasVal(rec.mental.execTime),
    "開始／結束時間、地點（客廳／如廁／臥床）與活動複選");

  setSummary("sleepSummaryStatus",
    `${b(sleepRecordText(rec.sleep))} (${metaText(rec.sleep)})`,
    hasVal(rec.sleep && rec.sleep.execTime),
    "起始／結束時間與睡眠狀態（淺眠／熟睡／哼哼聲／其他）");

  setSummary("symptomsSummaryStatus",
    `${b(symptomsRecordText(rec.symptoms))} (${metaText(rec.symptoms)})`,
    hasVal(rec.symptoms && rec.symptoms.execTime),
    "咳嗽／打噴嚏／疼痛／過度換氣／噁心／嘔吐，可另行新增其他症狀");

  setSummary("bellySummaryStatus",
    `${b(bellyRecordText(rec.belly))} (${metaText(rec.belly)})`,
    hasVal(rec.belly.execTime),
    "按摩部位（手／腳／背部／肩頸，可複選）");

  setSummary("procMassageSummaryStatus",
    `${b(procMassageRecordText(rec.procMassage))} (${metaText(rec.procMassage || {})})`,
    hasVal(rec.procMassage && rec.procMassage.execTime),
    "培雅指定：手／腳／腹部（腹部需記錄排氣量）");

  setSummary("edemaSummaryStatus",
    `${b(`水腫 ${formatEdemaText(rec.edema)}`)} (${metaText(rec.edema)})`,
    hasVal(rec.edema.execTime),
    "水腫部位（複選）1+~4+ 記錄");

  const hasSuctionRec = (rec.chest.steam || []).includes("抽痰");
  setSummary("chestSummaryStatus",
    `${b(`${(rec.chest.steam || []).length ? rec.chest.steam.join("、") : "未勾選處置"}｜${hasSuctionRec ? `抽痰 ${rec.chest.suctionAmount || "未選"}／${rec.chest.suctionColor || "未選"}／${rec.chest.suctionDensity || "未選"}` : "未執行抽痰"}`)} (${metaText(rec.chest)})`,
    (Array.isArray(rec.chest.steam) && rec.chest.steam.length > 0) || hasVal(rec.chest.note),
    "痰量（一點點／少／多）、顏色（白／黃）、稀稠（稀／稠）與備註");

  setSummary("noteSummaryStatus",
    `${b("已填寫備註（其他）")} (${metaText(rec.noteMeta)})`,
    hasVal(rec.note),
    "請填寫上方症狀項目未涵蓋的其他病患症狀");
}
