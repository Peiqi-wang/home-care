/* 護理師端｜數據圖表
 *
 * 生命徵象圖（體溫藍、心率紅、呼吸黑，退燒藥用星星標記）、血糖＆胰島素、血氧、舒張壓，
 * 時間區間用共用的區間選擇器（今日／7 天／30 天／3 個月／半年／1 年／自訂，可往前往後翻）。下方是藥物使用頻率圖。
 */

// 圖表用的小工具：日期轉字串、字串轉日期
const chartDateToStr = (d) => CareModel.ymd(d);
const chartParseDate = (str) => new Date(String(str) + "T00:00:00");
const chartNum = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };

// 目前選的時間區間（共用的區間選擇器給的 { key, start, end, days }）
let chartRange = null;

// 起迄日期內「有量測紀錄」的每一天（每日代表值＝當天平均，胰島素＝當天總量）；沒紀錄的日期不畫、不補值
function buildHistorySeries(startStr, endStr) {
  const keys = CareModel.V_KEYS;
  const res = { labels: [], dates: [] };
  keys.forEach(k => res[k] = []);
  if (!startStr || !endStr) return res;
  CareModel.range(startStr, endStr).filter(CareModel.hasVitals).forEach(d => {
    res.dates.push(d.date); res.labels.push(d.label);
    keys.forEach(k => res[k].push(d[k]));
  });
  return res;
}

// 「今日」看每小時；其他區間看每日代表值
function getChartRangeData(r) {
  if (!r) return buildHistorySeries(null, null);
  const cd = CareMasterDB.chartData;
  if (r.key === "day" && r.end === getTodayDateStr()) {
    return {
      labels: cd.hours, dates: cd.hours.map(() => r.end),
      bt: cd.bt, pulse: cd.pulse, resp: cd.resp,
      sugar: cd.sugar, spo2: cd.spo2, bpSystolic: cd.bpSystolic, bpDiastolic: cd.bpDiastolic, insulin: cd.insulin
    };
  }
  return buildHistorySeries(r.start, r.end);
}

// 圖表頁第一次打開時跑這個
function initCharts() {
  refreshMedNameSelectors();
  CareModel.rangePicker("chartRangePicker", {
    presets: ["day", "7", "30", "90", "180", "365", "custom"], value: "day",
    onChange: r => { chartRange = r; renderCharts(); }
  });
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
      String(e.content || "").replace(/｜備註[:：][\s\S]*$/, "").replace(/（共\s*\d+\s*項）/g, "").split("、")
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
      ? names.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join("")
      : `<option value="">（目前沒有藥物紀錄）</option>`;
    if (names.includes(keep)) medSel.value = keep;
  }
  const feverSel = document.getElementById("feverMedSelect");
  if (feverSel) {
    feverSel.innerHTML = `<option value="">（不標記）</option>` + names.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join("");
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
  const d = getChartRangeData(chartRange);
  const hourly = !!(chartRange && chartRange.key === "day" && chartRange.end === getTodayDateStr());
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
      if (hourly) return ev.date === d.dates[i] && String(ev.time).slice(0, 2) === String(lb).slice(0, 2);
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
      label: `★ ${feverMedName}`, data: starData,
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
  const bounds = chartRange;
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
    // 只列出有間斷（相隔超過 1 天）的地方；每天都有用就一句話帶過
    const rows = [];
    for (let i = 1; i < dates.length; i++) {
      const diff = Math.round((chartParseDate(dates[i]) - chartParseDate(dates[i - 1])) / 86400000);
      if (diff > 1) rows.push(`${labels[i - 1]} → ${labels[i]}：相隔 ${diff} 天`);
    }
    gapBox.innerHTML = `<p class="font-bold text-walnut-600">用藥間隔</p>` +
      (rows.length ? rows.map(r => `<p>${r}</p>`).join("") : `<p>${labels[0]}～${labels[labels.length - 1]} 每天都有用，沒有中斷</p>`);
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
