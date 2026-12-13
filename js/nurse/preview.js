/* 護理師端｜紀錄預覽
 *
 * 把今天每一筆實際存過的紀錄，依執行時間排好列出來（同一個小時的放在同一格），
 * 方便一眼看完今天做了什麼。歷史紀錄和交班總結也用同一套整理方式。
 */

// ===== 8. 護理紀錄預覽：以「每一筆實際照護紀錄」為單位，依實際 execTime 由早到晚排序 =====
// 判斷原則：
//   1. 不使用 rec.isCompleted 判斷整個小時（存任何一項就會是 true，不代表全部都有紀錄）
//   2. 每個照護項目各自成為一筆預覽紀錄，時間與護理師一律取該項自己的 execTime／operator
//      （備註取 noteMeta），不使用 hour:00 代替真正執行時間
//   3. 沒有 execTime＝尚未實際保存，不進入預覽；常規 plan、培雅指定值、預設勾選都不算實際紀錄
function parsePreviewTime(t) {
  const m = String(t || "").match(/^(\d{1,2}):(\d{2})/);
  return m ? (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) : null;
}

// 單一時段的實際紀錄 → 一筆一筆的紀錄事件（第 30 項預覽與第 37 項歷史時間軸共用同一套整理邏輯）
// 每筆帶 itemKey（對應照護項目）與 category（歷史摘要分類），時間／人員一律取該項自己的 execTime／operator
const HISTORY_CATEGORY_BY_ITEM = {
  water: "飲食", milk: "飲食", iv: "飲食",
  urine: "排泄", stool: "排泄", drain: "排泄",
  vitals: "生命體徵", sugar: "血糖",
  meds: "照護處置", turn: "照護處置", clean: "照護處置", wounds: "照護處置",
  mental: "照護處置", belly: "照護處置", procMassage: "照護處置", edema: "照護處置", chest: "照護處置",
  sleep: "照護處置", symptoms: "照護處置", note: "照護處置"
};

// 把一個時段的紀錄拆成一條一條（給預覽用）
function buildRecordEntries(rec) {
  const entries = [];
  // 有執行時間的才算真的有做
  const push = (meta, itemKey, icon, label, text) => {
    if (!meta || !hasVal(meta.execTime)) return;   // 沒有實際執行時間就不是實際紀錄
    const mins = parsePreviewTime(meta.execTime);
    entries.push({
      hour: rec.hour, itemKey,
      category: HISTORY_CATEGORY_BY_ITEM[itemKey] || "照護處置",
      icon, label, text,
      execTime: meta.execTime,
      operator: hasVal(meta.operator) ? meta.operator : "未紀錄",
      sortKey: (mins === null ? parseInt(rec.hour, 10) * 60 : mins)
    });
  };
  const r = rec;

  if (hasVal(r.water.actual)) push(r.water, 'water', 'droplet', '水', waterRecordText(r.water));
  if (hasMilkActual(r.milk))
    push(r.milk, 'milk', 'milk', '牛奶', milkRecordText(r.milk));
  if (hasVal(r.iv.type) || hasVal(r.iv.custom) || hasVal(r.iv.ml))
    push(r.iv, 'iv', 'syringe', 'IV／點滴', hasVal(r.iv.type) ? r.iv.type : `${r.iv.custom || ''} ${r.iv.ml || ''}`.trim());
  if ((Array.isArray(r.meds.items) && r.meds.items.length) || hasVal(r.meds.note))
    push(r.meds, 'meds', 'pill', '藥物／INHL', `${(r.meds.items || []).join('、') || '未勾選藥物'}（共 ${(r.meds.items || []).length} 項）${hasVal(r.meds.note) ? '｜備註：' + r.meds.note : ''}`);
  if (hasVal(r.glucose.sugar) || hasVal(r.glucose.insulin))
    push(r.glucose, 'sugar', 'droplets', '血糖／胰島素', `血糖 ${hasVal(r.glucose.sugar) ? r.glucose.sugar + ' mg/dL' : '—'}｜胰島素 ${hasVal(r.glucose.insulin) ? r.glucose.insulin : '—'}`);
  const vitalTxt = [['bp','BP'],['hr','HR'],['bt','BT'],['rr','RR'],['spo2','SpO₂']]
    .filter(([k]) => hasVal(r.vitals[k]))
    .map(([k, lb]) => `${lb} ${r.vitals[k]}${k === 'bt' ? '°C' : ''}`).join('、');
  if (vitalTxt) push(r.vitals, 'vitals', 'heart-pulse', '生命徵象', vitalTxt);
  if (hasVal(r.urine.amount))
    push(r.urine, 'urine', 'toilet', '排尿', `${r.urine.amount} c.c.（${r.urine.color || '未選'}／沉澱 ${r.urine.sediment || '未選'}）${hasVal(r.urine.custom) ? '／' + r.urine.custom : ''}`);
  if (hasStoolRecord(r.stool))
    push(r.stool, 'stool', 'toilet', '排便', `${r.stool.amount || '—'}（性質 ${r.stool.nature || '未選'}／排氣 ${r.stool.gas || '未選'}）${hasVal(r.stool.custom) ? '／' + r.stool.custom : ''}${stoolMassageText(r.stool)}`);
  if (hasDrainRecord(r.drainage))
    push(r.drainage, 'drain', 'flask-conical', '引流', drainRecordText(r.drainage));
  if (hasVal(r.turn.position)) push(r.turn, 'turn', 'refresh-cw', '翻身', r.turn.position);
  if (Array.isArray(r.clean.items) && r.clean.items.length)
    push(r.clean, 'clean', 'bath', '身體清潔', r.clean.items.join('、'));
  if (Array.isArray(r.wounds.items) && r.wounds.items.length)
    push(r.wounds, 'wounds', 'bandage', '傷口／塗藥', r.wounds.items.join('；'));
  push(r.mental, 'mental', 'brain', '精神活動', mentalRecordText(r.mental));
  if (r.sleep) push(r.sleep, 'sleep', 'bed', '睡眠', sleepRecordText(r.sleep));
  if (hasSymptomRecord(r.symptoms)) push(r.symptoms, 'symptoms', 'thermometer', '症狀', symptomsRecordText(r.symptoms));
  push(r.belly, 'belly', 'hand', '按摩', bellyRecordText(r.belly));
  if (r.procMassage) push(r.procMassage, 'procMassage', 'hand-heart', '處置按摩', procMassageRecordText(r.procMassage));
  if (EDEMA_PARTS.some(({ key }) => hasVal(r.edema[key])))
    push(r.edema, 'edema', 'footprints', '水腫', formatEdemaText(r.edema));
  if ((Array.isArray(r.chest.steam) && r.chest.steam.length) || hasVal(r.chest.note)) {
    const hasSuction = (r.chest.steam || []).includes('抽痰');
    push(r.chest, 'chest', 'wind', '胸腔治療',
      `${(r.chest.steam || []).join('、') || '未勾選處置'}${hasSuction ? `｜抽痰 ${r.chest.suctionAmount || '未選'}／${r.chest.suctionColor || '未選'}／${r.chest.suctionDensity || '未選'}` : ''}${hasVal(r.chest.note) ? '｜' + r.chest.note : ''}`);
  }
  if (hasVal(r.note)) push(r.noteMeta, 'note', 'notebook-pen', '備註（其他）', r.note);

  return entries;
}

// 把今天 24 個時段的紀錄全部收起來
function collectPreviewEntries() {
  const entries = [];
  for (let i = 0; i < 24; i++) {
    const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
    if (r) entries.push(...buildRecordEntries(r));
  }
  // 依實際執行時間由早到晚排序（同一時間再依紀錄時段排序，維持穩定順序）
  entries.sort((a, b) => (a.sortKey - b.sortKey) || a.hour.localeCompare(b.hour));
  return entries;
}

// 紀錄預覽：同一小時的紀錄共用一個外框；精簡呈現不顯示執行護理師／紀錄人員時段的小字，
// 但資料層的 operator／execTime 完全保留（buildRecordEntries 未更動），歷史／稽核仍可使用
// 紀錄預覽每一類的顏色：圖示底色、圖示文字色、時間軸圓點
const PREVIEW_CATEGORY_STYLE = {
  "生命體徵": ["bg-rose-50", "text-rose-600", "bg-rose-400"],
  "血糖": ["bg-amber-50", "text-amber-600", "bg-amber-400"],
  "飲食": ["bg-sky-50", "text-sky-600", "bg-sky-400"],
  "排泄": ["bg-emerald-50", "text-emerald-600", "bg-emerald-400"],
  "照護處置": ["bg-plum-50", "text-plum-700", "bg-plum-400"],
  "培雅指定任務": ["bg-plum-50", "text-plum-700", "bg-plum-500"]
};
// 一天分四段，紀錄多的時候比較好找
const PREVIEW_PERIODS = [
  { from: 0, to: 6, label: "凌晨", icon: "moon" }, { from: 6, to: 12, label: "上午", icon: "sunrise" },
  { from: 12, to: 18, label: "下午", icon: "sun" }, { from: 18, to: 24, label: "晚上", icon: "sunset" }
];

// 紀錄預覽：上面是各類筆數，下面依凌晨／上午／下午／晚上分段的時間軸，每筆只寫實際執行時間（不另外寫時段整點）
function renderPreviewList() {
  const entries = collectPreviewEntries();
  const box = document.getElementById("previewTimelineList");
  if (!box) return;
  if (entries.length === 0) {
    box.innerHTML = `<div class="py-10 text-center"><p class="flex justify-center mb-2 text-walnut-300">${UiIcon.html("clipboard-list", "w-8 h-8")}</p><p class="text-sm text-walnut-400">今天還沒有照護紀錄</p></div>`;
    return;
  }
  const sorted = entries.slice().sort((a, b) => (parsePreviewTime(a.execTime) ?? 0) - (parsePreviewTime(b.execTime) ?? 0));
  const style = c => PREVIEW_CATEGORY_STYLE[c] || PREVIEW_CATEGORY_STYLE["照護處置"];

  const counts = {};
  sorted.forEach(e => { counts[e.category] = (counts[e.category] || 0) + 1; });
  const summary = `
    <div class="flex flex-wrap gap-2 pb-1">
      <span class="px-3 py-1 rounded-full bg-walnut-800 text-white text-xs font-bold">共 ${sorted.length} 筆</span>
      ${Object.keys(PREVIEW_CATEGORY_STYLE).filter(c => counts[c]).map(c =>
        `<span class="px-3 py-1 rounded-full text-xs font-bold ${style(c)[0]} ${style(c)[1]}">${c} ${counts[c]}</span>`).join("")}
    </div>`;

  const row = e => {
    const [bg, fg, dot] = style(e.category);
    return `
      <div class="relative" style="padding-left:26px">
        <span class="absolute w-3 h-3 rounded-full ${dot} ring-4 ring-white" style="left:4px;top:20px"></span>
        <div class="bg-white rounded-2xl border border-walnut-200 px-3 py-2.5 flex items-start gap-3 shadow-sm">
          <span class="w-9 h-9 rounded-xl ${bg} ${fg} flex items-center justify-center flex-shrink-0">${UiIcon.html(e.icon, "w-5 h-5")}</span>
          <div class="min-w-0 flex-1">
            <p class="flex items-baseline gap-2 leading-snug">
              <span class="font-mono font-bold text-base text-honey-700">${escHtml(e.execTime)}</span>
              <span class="text-sm font-extrabold text-walnut-900 whitespace-nowrap">${escHtml(e.label)}</span>
              ${e.operator ? `<span class="ml-auto text-xs text-walnut-400 whitespace-nowrap">${escHtml(e.operator)}</span>` : ""}
            </p>
            <p class="text-sm text-walnut-700 leading-snug mt-0.5 break-words">${escHtml(e.text)}</p>
          </div>
        </div>
      </div>`;
  };

  const sections = PREVIEW_PERIODS.map(p => {
    const list = sorted.filter(e => { const h = Number(String(e.execTime || "").slice(0, 2)); return h >= p.from && h < p.to; });
    if (!list.length) return "";
    return `
      <section>
        <p class="flex items-center gap-2 text-sm font-bold text-walnut-700 mb-2">
          ${UiIcon.html(p.icon, "w-4 h-4")}${p.label}<span class="text-xs font-normal text-walnut-400">${String(p.from).padStart(2, "0")}:00–${String(p.to).padStart(2, "0")}:00・${list.length} 筆</span>
        </p>
        <div class="relative space-y-2">
          <span class="absolute w-0.5 bg-walnut-200 rounded-full" style="left:9px;top:12px;bottom:12px"></span>
          ${list.map(row).join("")}
        </div>
      </section>`;
  }).join("");
  box.innerHTML = summary + sections;
}

let vitalsChartInstance = null;
let glucoseInsulinChartInstance = null;
let spo2ChartInstance = null;
let diastolicChartInstance = null;
let medFreqChartInstance = null;
// 退燒藥標記：純圖表顯示設定，由使用者從「實際出現過的藥名」中選擇，
// 不回寫任何藥物資料、不建立全域藥物分類、不依藥名自行推論藥物類別
let feverMedName = "";
