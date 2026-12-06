/* 護理師端｜數據圖表
 *
 * 生命徵象圖（體溫藍、心率紅、呼吸黑，退燒藥用星星標記）、血糖＆胰島素、血氧、舒張壓，
 * 時間區間可選今日／一週／一個月／三個月／半年／自訂。下方是藥物使用頻率圖。
 */

const CHART_RANGE_KEYS = ['day', 'week', 'month', 'quarter', 'half', 'custom'];
const CHART_RANGE_DAYS = { day: 1, week: 7, month: 30, quarter: 90, half: 180 };

// 圖表用的小工具：日期轉字串、字串轉日期、加減天數、轉數字
const chartDateToStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const chartParseDate = (str) => new Date(String(str) + "T00:00:00");
const chartAddDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const chartNum = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };

// 取某一天的「每日代表值」：今天直接讀 hourlyRecords，其餘日期讀既有 historyByDate，
// 同一天有多筆時取當日最後一筆實際紀錄；沒有紀錄一律為 null（不補值、不造假）
function extractDayMetrics(dateStr) {
  const out = { bt: null, pulse: null, resp: null, sugar: null, spo2: null, bpSystolic: null, bpDiastolic: null, insulin: null };
  if (dateStr === getTodayDateStr()) {
    for (let i = 0; i < 24; i++) {
      const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
      if (!r) continue;
      if (r.vitals && hasVal(r.vitals.execTime)) {
        if (hasVal(r.vitals.bt)) out.bt = chartNum(r.vitals.bt);
        if (hasVal(r.vitals.hr)) out.pulse = chartNum(r.vitals.hr);
        if (hasVal(r.vitals.rr)) out.resp = chartNum(r.vitals.rr);
        if (hasVal(r.vitals.spo2)) out.spo2 = chartNum(r.vitals.spo2);
        if (hasVal(r.vitals.bp)) {
          const parts = String(r.vitals.bp).split("/");
          out.bpSystolic = chartNum(parts[0]);
          out.bpDiastolic = chartNum(parts[1]);
        }
      }
      if (r.glucose && hasVal(r.glucose.execTime)) {
        if (hasVal(r.glucose.sugar)) out.sugar = chartNum(r.glucose.sugar);
        if (hasVal(r.glucose.insulin)) out.insulin = chartNum(r.glucose.insulin);
      }
    }
    return out;
  }
  (CareMasterDB.historyByDate[dateStr] || []).forEach(e => {
    const c = String(e.content || "");
    if (e.itemKey === "vitals") {
      let m = c.match(/BT\s*([\d.]+)/); if (m) out.bt = chartNum(m[1]);
      m = c.match(/HR\s*([\d.]+)/); if (m) out.pulse = chartNum(m[1]);
      m = c.match(/RR\s*([\d.]+)/); if (m) out.resp = chartNum(m[1]);
      m = c.match(/SpO[₂2]\s*([\d.]+)/); if (m) out.spo2 = chartNum(m[1]);
      m = c.match(/BP\s*([\d.]+)\s*\/\s*([\d.]+)/);
      if (m) { out.bpSystolic = chartNum(m[1]); out.bpDiastolic = chartNum(m[2]); }
    } else if (e.itemKey === "sugar") {
      let m = c.match(/血糖\s*([\d.]+)/); if (m) out.sugar = chartNum(m[1]);
      m = c.match(/胰島素\s*([\d.]+)\s*U/i); if (m) out.insulin = chartNum(m[1]);
    }
  });
  return out;
}

// 依實際日期＋實際紀錄組出長區間資料；完全沒有紀錄的日期不會進入圖表（不硬拉長 history30d）
function buildHistorySeries(startStr, endStr) {
  const keys = ["bt", "pulse", "resp", "sugar", "spo2", "bpSystolic", "bpDiastolic", "insulin"];
  const res = { labels: [], dates: [] };
  keys.forEach(k => res[k] = []);
  if (!startStr || !endStr) return res;
  let cur = chartParseDate(startStr);
  const end = chartParseDate(endStr);
  let guard = 0;
  while (cur <= end && guard++ < 800) {
    const ds = chartDateToStr(cur);
    const m = extractDayMetrics(ds);
    if (keys.some(k => m[k] !== null && m[k] !== undefined)) {
      res.dates.push(ds);
      res.labels.push(`${cur.getMonth() + 1}/${String(cur.getDate()).padStart(2, "0")}`);
      keys.forEach(k => res[k].push(m[k]));
    }
    cur = chartAddDays(cur, 1);
  }
  return res;
}

// 目前時間區間的起迄日期（供藥物頻率圖與長區間圖共用同一套日期邏輯）
function getRangeDateBounds(range) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (range === "custom") {
    if (!customRangeStartStr || !customRangeEndStr) return null;
    return { start: customRangeStartStr, end: customRangeEndStr };
  }
  const n = CHART_RANGE_DAYS[range] || 30;
  return { start: chartDateToStr(chartAddDays(today, -(n - 1))), end: chartDateToStr(today) };
}

// 依目前選擇的時間區間，組出對應的標籤／日期與各項數值陣列
//   day            → 今天的每小時細部數據（CareMasterDB.chartData 原本的欄位）
//   week / month   → 近 7／30 天的每日代表值（既有 history30d）
//   quarter / half / custom → 依實際日期＋實際紀錄（historyByDate + 今天的 hourlyRecords）組成
function getChartRangeData(range) {
  const cd = CareMasterDB.chartData;
  if (range === "day") {
    const today = getTodayDateStr();
    return {
      labels: cd.hours, dates: cd.hours.map(() => today),
      bt: cd.bt, pulse: cd.pulse, resp: cd.resp,
      sugar: cd.sugar, spo2: cd.spo2, bpSystolic: cd.bpSystolic, bpDiastolic: cd.bpDiastolic, insulin: cd.insulin
    };
  }
  if (range === "week" || range === "month") {
    const days = range === "week" ? 7 : 30;
    const h = cd.history30d;
    const startIdx = h.bt.length - days;
    const slice = (arr) => arr.slice(startIdx);
    const today = new Date();
    const labels = [], dates = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      labels.push(`${d.getMonth() + 1}/${d.getDate().toString().padStart(2, "0")}`);
      dates.push(chartDateToStr(d));
    }
    return {
      labels, dates,
      bt: slice(h.bt), pulse: slice(h.pulse), resp: slice(h.resp),
      sugar: slice(h.sugar), spo2: slice(h.spo2),
      bpSystolic: slice(h.bpSystolic), bpDiastolic: slice(h.bpDiastolic), insulin: slice(h.insulin)
    };
  }
  const bounds = getRangeDateBounds(range);
  if (!bounds) return buildHistorySeries(null, null);
  return buildHistorySeries(bounds.start, bounds.end);
}

// 切換時間區間頁籤：更新按鈕選取樣式，重新畫圖
function switchChartRange(range) {
  activeChartRange = range;
  CHART_RANGE_KEYS.forEach(r => {
    const btn = document.getElementById(`chartRange-${r}`);
    if (!btn) return;
    btn.className = r === range
      ? "flex-shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl bg-honey-600 text-white font-bold warm-card text-xs"
      : "flex-shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl bg-white text-walnut-700 font-semibold border border-walnut-300 hover:border-honey-400 hover:text-honey-700 transition-colors text-xs";
  });
  const box = document.getElementById("customRangeBox");
  if (box) { box.classList.toggle("hidden", range !== "custom"); box.classList.toggle("flex", range === "custom"); }
  const hint = document.getElementById("customRangeHint");
  if (hint) hint.innerText = (range === "custom" && (!customRangeStartStr || !customRangeEndStr))
    ? "請選擇開始與結束日期後按套用" : "";
  renderCharts();
}

// 自訂區間：開始日期不可晚於結束日期；未通過檢查就不繪圖
function applyCustomChartRange() {
  const startEl = document.getElementById("customRangeStart");
  const endEl = document.getElementById("customRangeEnd");
  const hint = document.getElementById("customRangeHint");
  const st = startEl ? startEl.value : "";
  const en = endEl ? endEl.value : "";
  if (!st || !en) { if (hint) hint.innerText = "請選擇開始與結束日期"; return; }
  if (chartParseDate(st) > chartParseDate(en)) {
    if (hint) hint.innerText = "開始日期不可晚於結束日期";
    showToast("開始日期不可晚於結束日期");
    return;
  }
  if (hint) hint.innerText = "";
  customRangeStartStr = st;
  customRangeEndStr = en;
  activeChartRange = "custom";
  renderCharts();
}

// 圖表頁第一次打開時跑這個
function initCharts() {
  refreshMedNameSelectors();
  renderCharts();
}

// ===== 藥物紀錄：只使用「實際出現過的藥物名稱」，不新增任何藥物類別欄位 =====
function collectMedicationEvents() {
  const out = [];
  const today = getTodayDateStr();
  for (let i = 0; i < 24; i++) {
    const r = CareMasterDB.hourlyRecords[i.toString().padStart(2, "0")];
    if (!r || !r.meds || !hasVal(r.meds.execTime)) continue;
    (r.meds.items || []).forEach(n => {
      const name = String(n).trim();
      if (name) out.push({ date: today, time: r.meds.execTime, name });
    });
  }
  Object.keys(CareMasterDB.historyByDate || {}).forEach(ds => {
    if (ds === today) return;   // 今天已由 hourlyRecords 取得，避免重複計次
    (CareMasterDB.historyByDate[ds] || []).filter(e => e.itemKey === "meds").forEach(e => {
      String(e.content || "").replace(/（共\s*\d+\s*項）/g, "").split("、")
        .map(x => x.trim()).filter(Boolean)
        .forEach(name => out.push({ date: ds, time: e.time, name }));
    });
  });
  return out;
}

// 從所有用藥紀錄裡撈出出現過的藥名
const getMedicationNames = () =>
  Array.from(new Set(collectMedicationEvents().map(e => e.name))).sort((a, b) => a.localeCompare(b, "zh-Hant"));

// 藥名下拉選單（藥物頻率圖 + 退燒藥標記）一律以實際紀錄為來源
function refreshMedNameSelectors() {
  const names = getMedicationNames();
  const medSel = document.getElementById("medFreqSelect");
  if (medSel) {
    const keep = medSel.value;
    medSel.innerHTML = names.length
      ? names.map(n => `<option value="${n}">${n}</option>`).join("")
      : `<option value="">（目前沒有藥物紀錄）</option>`;
    if (names.includes(keep)) medSel.value = keep;
  }
  const feverSel = document.getElementById("feverMedSelect");
  if (feverSel) {
    feverSel.innerHTML = `<option value="">（不標記）</option>` + names.map(n => `<option value="${n}">${n}</option>`).join("");
    feverSel.value = names.includes(feverMedName) ? feverMedName : "";
    if (!names.includes(feverMedName)) feverMedName = "";
  }
}

// 退燒藥選單換了就重畫
function onFeverMedChange() {
  const sel = document.getElementById("feverMedSelect");
  feverMedName = sel ? sel.value : "";
  renderCharts();
}

// 沒資料時顯示「目前沒有資料」那塊
const toggleChartEmpty = (id, isEmpty) => {
  const el = document.getElementById(id);
  if (el) el.classList.toggle("hidden", !isEmpty);
};

// 把所有圖表重新畫一遍
function renderCharts() {
  refreshMedNameSelectors();
  const d = getChartRangeData(activeChartRange);
  const isEmpty = !d.labels || d.labels.length === 0;
  ["vitalsChartEmpty", "glucoseInsulinChartEmpty", "spo2ChartEmpty", "diastolicChartEmpty"]
    .forEach(id => toggleChartEmpty(id, isEmpty));

  [["vitalsChartInstance", vitalsChartInstance], ["glucoseInsulinChartInstance", glucoseInsulinChartInstance],
   ["spo2ChartInstance", spo2ChartInstance], ["diastolicChartInstance", diastolicChartInstance]].forEach(() => {});
  if (vitalsChartInstance) { vitalsChartInstance.destroy(); vitalsChartInstance = null; }
  if (glucoseInsulinChartInstance) { glucoseInsulinChartInstance.destroy(); glucoseInsulinChartInstance = null; }
  if (spo2ChartInstance) { spo2ChartInstance.destroy(); spo2ChartInstance = null; }
  if (diastolicChartInstance) { diastolicChartInstance.destroy(); diastolicChartInstance = null; }

  if (isEmpty) { renderMedFreqChart(); return; }

  const baseOpts = { responsive: true, maintainAspectRatio: false };

  // 1. 生命徵象：體溫藍線／心率紅線／呼吸黑線（三者同一張圖）
  //    ⭐ 為退燒藥實際施打標記，只有「該時間點本來就有體溫紀錄」時才標，不製造假體溫
  const medEvents = collectMedicationEvents();
  const starData = d.labels.map((lb, i) => {
    if (!feverMedName) return null;
    const bt = d.bt[i];
    if (bt === null || bt === undefined) return null;
    const hit = medEvents.some(ev => {
      if (ev.name !== feverMedName) return false;
      if (activeChartRange === "day") return ev.date === d.dates[i] && String(ev.time).slice(0, 2) === String(lb).slice(0, 2);
      return ev.date === d.dates[i];
    });
    return hit ? bt : null;
  });
  const vitalsDatasets = [
    { label: '體溫 BT (°C)', data: d.bt, borderColor: '#2563EB', backgroundColor: '#2563EB', tension: 0.3 },
    { label: '心率 Pulse (次/分)', data: d.pulse, borderColor: '#DC2626', backgroundColor: '#DC2626', tension: 0.3 },
    { label: '呼吸 Resp (次/分)', data: d.resp, borderColor: '#111827', backgroundColor: '#111827', tension: 0.3 }
  ];
  if (feverMedName && starData.some(v => v !== null)) {
    vitalsDatasets.push({
      label: `⭐ ${feverMedName}`, data: starData,
      showLine: false, pointStyle: 'star', pointRadius: 10, pointHoverRadius: 12,
      borderColor: '#EAB308', backgroundColor: '#EAB308'
    });
  }
  vitalsChartInstance = new Chart(document.getElementById("vitalsChart").getContext("2d"), {
    type: 'line', data: { labels: d.labels, datasets: vitalsDatasets }, options: baseOpts
  });

  // 2. 血糖與胰島素歷史紀錄（雙 Y 軸，只呈現歷史，不做任何劑量建議）
  glucoseInsulinChartInstance = new Chart(document.getElementById("glucoseInsulinChart").getContext("2d"), {
    type: 'line',
    data: {
      labels: d.labels,
      datasets: [
        { label: '血糖 (mg/dL)', data: d.sugar, borderColor: '#9C5768', backgroundColor: '#9C5768', tension: 0.3, yAxisID: 'ySugar' },
        { label: '胰島素 (U)', data: d.insulin, borderColor: '#B5563F', backgroundColor: '#B5563F', tension: 0.3, yAxisID: 'yInsulin' }
      ]
    },
    options: Object.assign({}, baseOpts, {
      scales: {
        ySugar: { type: 'linear', position: 'left', title: { display: true, text: '血糖 mg/dL' } },
        yInsulin: { type: 'linear', position: 'right', title: { display: true, text: '胰島素 U' }, grid: { drawOnChartArea: false } }
      }
    })
  });

  // 3. 血氧 SpO₂（獨立）
  spo2ChartInstance = new Chart(document.getElementById("spo2Chart").getContext("2d"), {
    type: 'line',
    data: { labels: d.labels, datasets: [{ label: '血氧 SpO₂ (%)', data: d.spo2, borderColor: '#5B8A73', backgroundColor: '#5B8A73', tension: 0.3 }] },
    options: baseOpts
  });

  // 4. 舒張壓（獨立；本頁不畫收縮壓，但 bpSystolic 資料仍完整保留供其他報表使用）
  diastolicChartInstance = new Chart(document.getElementById("diastolicChart").getContext("2d"), {
    type: 'line',
    data: { labels: d.labels, datasets: [{ label: 'BP 舒張壓 (mmHg)', data: d.bpDiastolic, borderColor: '#C08A5A', backgroundColor: '#C08A5A', tension: 0.3 }] },
    options: baseOpts
  });

  renderMedFreqChart();
}

// ===== 藥物使用頻率：依實際藥名統計「這個區間內用了幾次」，並列出相鄰用藥日期的相隔天數 =====
function renderMedFreqChart() {
  const canvas = document.getElementById("medFreqChart");
  const gapBox = document.getElementById("medFreqGapList");
  if (!canvas) return;
  if (medFreqChartInstance) { medFreqChartInstance.destroy(); medFreqChartInstance = null; }
  const sel = document.getElementById("medFreqSelect");
  const name = sel ? sel.value : "";
  const bounds = getRangeDateBounds(activeChartRange);
  const events = name && bounds
    ? collectMedicationEvents().filter(e => e.name === name && e.date >= bounds.start && e.date <= bounds.end)
    : [];
  if (gapBox) gapBox.innerHTML = "";
  if (events.length === 0) {
    toggleChartEmpty("medFreqEmpty", true);
    return;
  }
  toggleChartEmpty("medFreqEmpty", false);
  const countByDate = {};
  events.forEach(e => { countByDate[e.date] = (countByDate[e.date] || 0) + 1; });
  const dates = Object.keys(countByDate).sort();
  const labels = dates.map(ds => { const d = chartParseDate(ds); return `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, "0")}`; });
  // 單位：只有實際藥名就是 Primperan 時才顯示「支／天」，其餘一律以「次／天」表示，不替其他藥猜單位
  const unit = (name === "Primperan") ? "支／天" : "次／天";
  medFreqChartInstance = new Chart(canvas.getContext("2d"), {
    type: 'bar',
    data: { labels, datasets: [{ label: `${name}（${unit}）`, data: dates.map(ds => countByDate[ds]), backgroundColor: '#3B7CA8' }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: unit } } }
    }
  });
  if (gapBox && dates.length > 1) {
    const rows = [];
    for (let i = 1; i < dates.length; i++) {
      const diff = Math.round((chartParseDate(dates[i]) - chartParseDate(dates[i - 1])) / 86400000);
      rows.push(`${labels[i - 1]} → ${labels[i]}：相隔 ${diff} 天`);
    }
    gapBox.innerHTML = `<p class="font-bold text-walnut-600">相鄰用藥日期相隔天數</p>` +
      rows.map(r => `<p>${r}</p>`).join("");
  }
}

// BP 的統一文字格式：收縮壓/舒張壓（缺任一值時以 — 顯示，不自行補值）
// 護理師圖表頁已不畫收縮壓，但醫師摘要報表仍需完整 BP，因此保留以下兩個函式
function formatBpAt(idx) {
  const cd = CareMasterDB.chartData;
  const sys = cd.bpSystolic ? cd.bpSystolic[idx] : null;
  const dia = cd.bpDiastolic ? cd.bpDiastolic[idx] : null;
  if (sys === null || sys === undefined) return "—";
  return `${sys}/${dia === null || dia === undefined ? "—" : dia}`;
}

// 血壓顯示成 120/80，缺值就放破折號
function formatBp(sys, dia) {
  if (sys === null || sys === undefined) return "—";
  return `${sys}/${dia === null || dia === undefined ? "—" : dia}`;
}
