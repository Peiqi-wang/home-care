/* 護理師端｜每月總表
 *
 * 每天一列：水、牛奶、點滴、尿、便、引流，算出熱量、Intake、Output、Total。
 * 公式：Intake = 水 + 牛奶 + IVF；Output = U + S + 引流；Total = Intake - Output。
 * 引流量是從當天每小時的引流紀錄自動加總的。
 */

// 每月總表唯一的計算來源（月表與醫師報表共用）：
//   熱量   = 牛奶 c.c.（已確認：牛奶 1 c.c. = 1 卡），不使用另存的 row.calories
//   Intake = 水 + 牛奶 + IVF
//   Output = U + S + 引流（引流量納入 Output，欄位仍獨立顯示詳細文字）
//   Total  = Intake - Output
// ===== 24. 引流：月表的「引流」欄不再使用寫死值，一律由當日實際的每小時引流紀錄自動帶入 =====
// 護理師只在每小時照護紀錄填寫引流（saveSingleItem('drain') → hourlyRecords[h].drainage），
// 月表不提供輸入欄，只讀取；可安全轉成數字的實際 c.c. 會計入 Output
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

// 算一列的熱量、Intake、Output、平衡（row 是 CareModel.range 給的一天；引流量已在 row.drain）
function calcMonthlyRow(row) {
  const num = (v) => Number(v) || 0;
  const calories = num(row.milk);
  const intake = CareModel.intakeOf(row);
  const output = CareModel.outputOf(row);
  const total = intake - output;
  return { calories, intake, output, drain: num(row.drain), total: `${total >= 0 ? "+" : ""}${total}` };
}

// 目前選的區間（共用區間選擇器）
let monthlyRange = null;
function initMonthlyTable() {
  CareModel.rangePicker("monthlyRangePicker", {
    presets: ["7", "30", "90", "180", "365", "custom"], value: "30",
    onChange: r => { monthlyRange = r; renderMonthlyTable(); }
  });
}

// 日期排序：true＝新的在上面
let monthlyNewestFirst = true;
// 切換日期排序（新→舊／舊→新）
function toggleMonthlySort() {
  monthlyNewestFirst = !monthlyNewestFirst;
  renderMonthlyTable();
}

// 畫總表：預設新的日期在上面、只列有紀錄的日子；勾掉「只看有紀錄的日子」就連空白的日子一起列（顯示「—」）
function renderMonthlyTable() {
  const body = document.getElementById("monthlyTableBody");
  if (!body) return;
  if (!monthlyRange) { initMonthlyTable(); return; }
  let rows = CareModel.range(monthlyRange.start, monthlyRange.end);
  if (monthlyNewestFirst) rows.reverse();
  const sortLabel = monthlyNewestFirst ? "新 → 舊" : "舊 → 新";
  const sb = document.getElementById("monthlySortBtn");
  if (sb) sb.innerHTML = `${UiIcon.html("arrow-up-down", "w-3.5 h-3.5")} 日期：${sortLabel}`;
  const sa = document.getElementById("monthlySortArrow");
  if (sa) sa.innerHTML = UiIcon.html(monthlyNewestFirst ? "arrow-down" : "arrow-up", "w-3.5 h-3.5");
  const onlyEl = document.getElementById("monthlyOnlyRecorded");
  const onlyRecorded = !onlyEl || onlyEl.checked;
  const n = v => v == null ? "—" : Math.round(v);
  const recorded = rows.filter(CareModel.hasIO);
  const sum = k => recorded.reduce((t, r) => t + (Number(r[k]) || 0), 0);
  const note = document.getElementById("monthlyRangeNote");
  if (note) note.textContent = recorded.length
    ? `共 ${rows.length} 天，有紀錄 ${recorded.length} 天｜每日平均 Intake ${Math.round(recorded.reduce((t, r) => t + CareModel.intakeOf(r), 0) / recorded.length)}、Output ${Math.round(recorded.reduce((t, r) => t + CareModel.outputOf(r), 0) / recorded.length)} c.c.`
    : `共 ${rows.length} 天，這段期間沒有進出量紀錄`;
  const shown = onlyRecorded ? rows.filter(CareModel.hasIO) : rows;
  if (!shown.length) { body.innerHTML = `<tr><td colspan="11" class="p-6 text-center text-walnut-400">這段期間沒有進出量紀錄</td></tr>`; return; }
  body.innerHTML = shown.map(row => {
    const has = CareModel.hasIO(row);
    const calc = calcMonthlyRow(row);
    const isToday = row.date === getTodayDateStr();
    return `
    <tr class="hover:bg-walnut-50 ${has ? "" : "text-walnut-300"}">
      <td class="p-2.5 font-bold whitespace-nowrap">${row.label}${isToday ? '<span class="text-xs text-honey-600 ml-1">今天</span>' : ""}</td>
      <td class="p-2.5 font-mono">${n(row.water)}</td>
      <td class="p-2.5 font-mono">${n(row.milk)}</td>
      <td class="p-2.5 font-mono">${n(row.ivf)}</td>
      <td class="p-2.5 font-mono bg-amber-50/50 font-bold text-amber-800">${has ? calc.calories : "—"}</td>
      <td class="p-2.5 font-mono font-bold text-honey-700">${has ? calc.intake : "—"}</td>
      <td class="p-2.5 font-mono">${n(row.u)}</td>
      <td class="p-2.5 font-mono">${n(row.s)}</td>
      <td class="p-2.5 text-walnut-400" style="min-width:14rem">${escHtml(getDrainTextForDate(row.date))}</td>
      <td class="p-2.5 font-mono font-bold text-rose-700">${has ? calc.output : "—"}</td>
      <td class="p-2.5 font-mono font-bold text-walnut-900">${has ? calc.total : "—"}</td>
    </tr>`;
  }).join('') + (recorded.length > 1 ? `
    <tr class="bg-walnut-50 font-bold border-t-2 border-walnut-200">
      <td class="p-2.5">合計</td><td class="p-2.5 font-mono">${sum("water")}</td><td class="p-2.5 font-mono">${sum("milk")}</td><td class="p-2.5 font-mono">${sum("ivf")}</td>
      <td class="p-2.5 font-mono text-amber-800">${sum("milk")}</td><td class="p-2.5 font-mono text-honey-700">${sum("water") + sum("milk") + sum("ivf")}</td>
      <td class="p-2.5 font-mono">${sum("u")}</td><td class="p-2.5 font-mono">${sum("s")}</td><td class="p-2.5 font-mono">${sum("drain")}</td>
      <td class="p-2.5 font-mono text-rose-700">${sum("u") + sum("s") + sum("drain")}</td>
      <td class="p-2.5 font-mono">${(() => { const t = sum("water") + sum("milk") + sum("ivf") - sum("u") - sum("s") - sum("drain"); return (t >= 0 ? "+" : "") + t; })()}</td>
    </tr>` : "");
}
