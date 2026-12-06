/* 護理師端｜每月總表
 *
 * 每天一列：水、牛奶、點滴、尿、便、引流，算出熱量、Intake、Output、Total。
 * 公式：Intake = 水 + 牛奶 + IVF；Output = U + S + 引流；Total = Intake - Output。
 * 引流量是從當天每小時的引流紀錄自動加總的。
 */

// 每月總表：依「今天」即時往回推算每一列的日期（最後一列＝今天），不寫死日期字串
// 避免像固定處置提醒那樣，寫死的日期隨真實時間經過，跟「今天」越差越多天
function reseedMonthlyTableDates() {
  const rows = CareMasterDB.monthlyTable;
  const n = rows.length;
  const today = new Date();
  rows.forEach((row, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (n - 1 - i));
    row.date = `${d.getMonth() + 1}/${d.getDate().toString().padStart(2, "0")}`;
  });
}

// 每月總表唯一的計算來源（月表與醫師報表共用）：
//   熱量   = 牛奶 c.c.（已確認：牛奶 1 c.c. = 1 卡），不使用另存的 row.calories
//   Intake = 水 + 牛奶 + IVF
//   Output = U + S + 引流（引流量納入 Output，欄位仍獨立顯示詳細文字）
//   Total  = Intake - Output
// ===== 24. 引流：月表的「引流」欄不再使用寫死值，一律由當日實際的每小時引流紀錄自動帶入 =====
// 護理師只在每小時照護紀錄填寫引流（saveSingleItem('drain') → hourlyRecords[h].drainage），
// 月表不提供輸入欄，只讀取；可安全轉成數字的實際 c.c. 會計入 Output
// 月表列的日期為 M/DD，轉成 YYYY-MM-DD 才能與 hourlyRecords（今天）／historyByDate 對應
function getMonthlyRowDateStr(row) {
  const m = String(row && row.date || "").match(/^(\d{1,2})[\/-](\d{1,2})$/);
  if (!m) return null;
  const y = new Date().getFullYear();
  return `${y}-${String(Number(m[1])).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
}

// 取得某一天的引流顯示文字：
//   今天  → 直接讀 hourlyRecords 各時段實際保存的 drainage
//   其他日期 → 讀既有歷史紀錄（第 37 項的 historyByDate），不另建第二套引流資料
//   沒有紀錄 → "—"
// 註：需求未定義「同一天有多筆引流時要取哪一筆」，因此不猜測、不加總，
//     在同一格內依時間並列全部紀錄，確保資料不遺失
function getDrainTextForDate(dateStr) {
  if (!dateStr) return "—";
  const items = [];
  if (dateStr === getTodayDateStr()) {
    for (let i = 0; i < 24; i++) {
      const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
      if (!r || !hasDrainRecord(r.drainage)) continue;
      const t = hasVal(r.drainage.execTime) ? r.drainage.execTime : (r.drainage.time || `${r.hour}:00`);
      items.push(`${t} ${drainRecordText(r.drainage)}`);
    }
  } else {
    (CareMasterDB.historyByDate[dateStr] || [])
      .filter(e => e.itemKey === "drain" && e.source === "nurse")
      .forEach(e => items.push(`${e.time} ${e.content}`));
  }
  return items.length ? items.join("；") : "—";
}

// 某一天可計入 Output 的引流量（c.c.）：
//   今天     → 直接讀 hourlyRecords（通用引流欄是自由文字，只有整格就是純數字時才安全採計；
//              胃液引流／PTCD 為數字欄位，勾選且有值才採計；顏色一律不參與計算）
//   其他日期 → 從既有歷史紀錄文字中擷取「N c.c.」；無法可靠辨識者視為 0，原始文字仍完整保留
function drainAmountFromText(text) {
  let sum = 0;
  String(text || "").replace(/(\d+(?:\.\d+)?)\s*c\.c\./g, (m, n) => { sum += Number(n); return m; });
  return sum;
}

// 某一天引流加起來多少
function getDrainAmountForDate(dateStr) {
  if (!dateStr) return 0;
  let sum = 0;
  if (dateStr === getTodayDateStr()) {
    for (let i = 0; i < 24; i++) {
      const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
      if (!r || !r.drainage) continue;
      const raw = String(r.drainage.amount || "").trim();
      if (raw !== "" && /^\d+(\.\d+)?$/.test(raw)) sum += Number(raw);
      const g = r.drainage.gastric, pt = r.drainage.ptcd;
      if (g && g.checked && hasVal(g.amount) && !isNaN(Number(g.amount))) sum += Number(g.amount);
      if (pt && pt.checked && hasVal(pt.amount) && !isNaN(Number(pt.amount))) sum += Number(pt.amount);
    }
    return sum;
  }
  (CareMasterDB.historyByDate[dateStr] || [])
    .filter(e => e.itemKey === "drain")
    .forEach(e => { sum += drainAmountFromText(e.content); });
  return sum;
}

// 算一列的熱量、Intake、Output、平衡
function calcMonthlyRow(row) {
  const num = (v) => Number(v) || 0;
  const calories = num(row.milk);
  const intake = num(row.water) + num(row.milk) + num(row.ivf);
  const drain = getDrainAmountForDate(getMonthlyRowDateStr(row));   // 引流納入 Output
  const output = num(row.u) + num(row.s) + drain;
  const total = intake - output;
  return { calories, intake, output, drain, total: `${total >= 0 ? "+" : ""}${total}` };
}

// 畫每月總表
function renderMonthlyTable() {
  document.getElementById("monthlyTableBody").innerHTML = CareMasterDB.monthlyTable.map(row => {
    const calc = calcMonthlyRow(row);
    return `
    <tr class="hover:bg-walnut-50">
      <td class="p-2.5 font-bold">${row.date}</td>
      <td class="p-2.5 font-mono">${row.water}</td>
      <td class="p-2.5 font-mono">${row.milk}</td>
      <td class="p-2.5 font-mono">${row.ivf}</td>
      <td class="p-2.5 font-mono bg-amber-50/50 font-bold text-amber-800">${calc.calories}</td>
      <td class="p-2.5 font-mono font-bold text-honey-700">${calc.intake}</td>
      <td class="p-2.5 font-mono">${row.u}</td>
      <td class="p-2.5 font-mono">${row.s}</td>
      <td class="p-2.5 text-walnut-400">${getDrainTextForDate(getMonthlyRowDateStr(row))}</td>
      <td class="p-2.5 font-mono font-bold text-rose-700">${calc.output}</td>
      <td class="p-2.5 font-mono font-bold text-walnut-900">${calc.total}</td>
    </tr>
  `;
  }).join('');
}
