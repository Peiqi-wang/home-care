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

  if (hasVal(r.water.actual)) push(r.water, 'water', '💧', '水', waterRecordText(r.water));
  if (hasMilkActual(r.milk))
    push(r.milk, 'milk', '🥛', '牛奶', milkRecordText(r.milk));
  if (hasVal(r.iv.type) || hasVal(r.iv.custom) || hasVal(r.iv.ml))
    push(r.iv, 'iv', '💉', 'IV／點滴', hasVal(r.iv.type) ? r.iv.type : `${r.iv.custom || ''} ${r.iv.ml || ''}`.trim());
  if ((Array.isArray(r.meds.items) && r.meds.items.length) || hasVal(r.meds.note))
    push(r.meds, 'meds', '💊', '藥物／INHL', `${(r.meds.items || []).join('、') || '未勾選藥物'}（共 ${(r.meds.items || []).length} 項）${hasVal(r.meds.note) ? '｜備註：' + r.meds.note : ''}`);
  if (hasVal(r.glucose.sugar) || hasVal(r.glucose.insulin))
    push(r.glucose, 'sugar', '🩸', '血糖／胰島素', `血糖 ${hasVal(r.glucose.sugar) ? r.glucose.sugar + ' mg/dL' : '—'}｜胰島素 ${hasVal(r.glucose.insulin) ? r.glucose.insulin : '—'}`);
  const vitalTxt = [['bp','BP'],['hr','HR'],['bt','BT'],['rr','RR'],['spo2','SpO₂']]
    .filter(([k]) => hasVal(r.vitals[k]))
    .map(([k, lb]) => `${lb} ${r.vitals[k]}${k === 'bt' ? '°C' : ''}`).join('、');
  if (vitalTxt) push(r.vitals, 'vitals', '❤️', '生命徵象', vitalTxt);
  if (hasVal(r.urine.amount))
    push(r.urine, 'urine', '🚽', '排尿', `${r.urine.amount} c.c.（${r.urine.color || '未選'}／沉澱 ${r.urine.sediment || '未選'}）${hasVal(r.urine.custom) ? '／' + r.urine.custom : ''}`);
  if (hasStoolRecord(r.stool))
    push(r.stool, 'stool', '💩', '排便', `${r.stool.amount || '—'}（性質 ${r.stool.nature || '未選'}／排氣 ${r.stool.gas || '未選'}）${hasVal(r.stool.custom) ? '／' + r.stool.custom : ''}${stoolMassageText(r.stool)}`);
  if (hasDrainRecord(r.drainage))
    push(r.drainage, 'drain', '🧪', '引流', drainRecordText(r.drainage));
  if (hasVal(r.turn.position)) push(r.turn, 'turn', '🔄', '翻身', r.turn.position);
  if (Array.isArray(r.clean.items) && r.clean.items.length)
    push(r.clean, 'clean', '🧼', '身體清潔', r.clean.items.join('、'));
  if (Array.isArray(r.wounds.items) && r.wounds.items.length)
    push(r.wounds, 'wounds', '🩹', '傷口／塗藥', r.wounds.items.join('；'));
  push(r.mental, 'mental', '🧠', '精神活動', mentalRecordText(r.mental));
  if (r.sleep) push(r.sleep, 'sleep', '🛏️', '睡眠', sleepRecordText(r.sleep));
  if (hasSymptomRecord(r.symptoms)) push(r.symptoms, 'symptoms', '🤒', '症狀', symptomsRecordText(r.symptoms));
  push(r.belly, 'belly', '👐', '按摩', bellyRecordText(r.belly));
  if (r.procMassage) push(r.procMassage, 'procMassage', '🤲', '處置按摩', procMassageRecordText(r.procMassage));
  if (EDEMA_PARTS.some(({ key }) => hasVal(r.edema[key])))
    push(r.edema, 'edema', '🦶', '水腫', formatEdemaText(r.edema));
  if ((Array.isArray(r.chest.steam) && r.chest.steam.length) || hasVal(r.chest.note)) {
    const hasSuction = (r.chest.steam || []).includes('抽痰');
    push(r.chest, 'chest', '🫁', '胸腔治療',
      `${(r.chest.steam || []).join('、') || '未勾選處置'}${hasSuction ? `｜抽痰 ${r.chest.suctionAmount || '未選'}／${r.chest.suctionColor || '未選'}／${r.chest.suctionDensity || '未選'}` : ''}${hasVal(r.chest.note) ? '｜' + r.chest.note : ''}`);
  }
  if (hasVal(r.note)) push(r.noteMeta, 'note', '📝', '備註（其他）', r.note);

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

// 預覽分組：一律依「實際執行時間 execTime 的小時」分組，不用 rec.hour，
// 因為護理師可以自行調整實際執行時間，畫面必須以實際時間為準。
// 沒有實際紀錄的小時不會建立空白分組（維持原本「空白時段不顯示」的原則）
function groupPreviewEntriesByHour(entries) {
  const groups = new Map();
  entries.forEach(e => {
    const hh = String(e.execTime || "").slice(0, 2);
    if (!groups.has(hh)) groups.set(hh, []);
    groups.get(hh).push(e);
  });
  return Array.from(groups.entries())
    .map(([hour, items]) => ({
      hour,
      // 同一格內仍依實際時間由早到晚排序，並保留每一筆的精確 execTime
      items: items.slice().sort((a, b) => (parsePreviewTime(a.execTime) ?? 0) - (parsePreviewTime(b.execTime) ?? 0))
    }))
    .sort((a, b) => a.hour.localeCompare(b.hour));
}

// 紀錄預覽：同一小時的紀錄共用一個外框；精簡呈現不顯示執行護理師／紀錄人員時段的小字，
// 但資料層的 operator／execTime 完全保留（buildRecordEntries 未更動），歷史／稽核仍可使用
function renderPreviewList() {
  const entries = collectPreviewEntries();
  const box = document.getElementById("previewTimelineList");
  if (!box) return;
  if (entries.length === 0) {
    box.innerHTML = `<p class="p-6 text-center text-xs text-walnut-400 italic">今日尚無實際照護紀錄</p>`;
    return;
  }
  box.innerHTML = groupPreviewEntriesByHour(entries).map(g => `
    <div class="p-3 bg-walnut-50 rounded-2xl border border-walnut-200 text-xs space-y-1.5" data-preview-hour="${g.hour}">
      <p class="font-mono font-bold text-honey-700 text-sm">${g.hour}:00</p>
      <div class="space-y-1">
        ${g.items.map(e => `
          <p class="text-walnut-700 leading-snug flex items-start gap-2">
            <span class="font-mono font-bold text-walnut-500 w-[44px] flex-shrink-0">${e.execTime}</span>
            <span class="min-w-0 flex-1">${e.icon} <b class="text-walnut-900">${e.label}：</b>${e.text}</span>
          </p>`).join('')}
      </div>
    </div>`).join('');
}

let vitalsChartInstance = null;
let glucoseInsulinChartInstance = null;
let spo2ChartInstance = null;
let diastolicChartInstance = null;
let medFreqChartInstance = null;
let activeChartRange = "day"; // 'day' | 'week' | 'month' | 'quarter' | 'half' | 'custom'
let customRangeStartStr = "";
let customRangeEndStr = "";
// 退燒藥標記：純圖表顯示設定，由使用者從「實際出現過的藥名」中選擇，
// 不回寫任何藥物資料、不建立全域藥物分類、不依藥名自行推論藥物類別
let feverMedName = "";
