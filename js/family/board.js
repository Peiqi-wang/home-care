/* 家屬端｜家屬看板
 *
 * 只給家屬看病人的數據：最新量測（體溫、心跳、血壓、血氧、呼吸、血糖）、今天的進出量、
 * 最近幾天到三個月的變化圖。看不到護理紀錄的文字。
 * 登入後資料來自資料庫的 family_vitals、family_io（js/shared/cloud-sync.js 的 loadFamily 放進 CareMasterDB）；
 * 沒登入時用 js/shared/demo-data.js 的示範資料。
 */

// 每一項數據：名稱、單位、小數位數、一般成人參考範圍、每日資料（CareModel）的欄位名稱
const FAMILY_METRICS = [
  { key: "bt", label: "體溫", unit: "°C", icon: "thermometer", dp: 1, lo: 36, hi: 37.5, day: "bt", color: "#2563EB" },
  { key: "hr", label: "心跳", unit: "次/分", icon: "heart-pulse", dp: 0, lo: 60, hi: 100, day: "pulse", color: "#DC2626" },
  { key: "bp", label: "血壓", unit: "mmHg", icon: "stethoscope", dp: 0, lo: 90, hi: 140, loD: 60, hiD: 90, day: "bpSystolic", dayD: "bpDiastolic", color: "#7C3AED", colorD: "#C084FC" },
  { key: "spo2", label: "血氧", unit: "%", icon: "wind", dp: 0, lo: 95, hi: 100, day: "spo2", color: "#16A34A" },
  { key: "rr", label: "呼吸", unit: "次/分", icon: "wind", dp: 0, lo: 12, hi: 20, day: "resp", color: "#0F766E" },
  { key: "glucose", label: "血糖", unit: "mg/dL", icon: "droplets", dp: 0, lo: 70, hi: 180, day: "sugar", color: "#B45309" }
];
// 進出量的分類
const IO_IN = [["water", "水"], ["milk", "牛奶"], ["ivf", "點滴"]];
const IO_OUT = [["u", "尿"], ["s", "大便"], ["drain", "引流"]];

let familyRange = null, familyMetric = "bt";
const familyCharts = [];

// 今天的日期字串（2026-12-09）
function getTodayDateStr() { return CareModel.ymd(new Date()); }
// 有沒有登入（登入後才有資料庫來的數據）
const familyLoggedIn = () => Array.isArray(CareMasterDB.familyVitals);

// 每一筆量測：{ at, bt, hr, rr, spo2, sbp, dbp, glucose }，由舊到新
//   登入：資料庫來的；示範：今天每小時紀錄裡有存的量測
function familyVitalRows() {
  if (familyLoggedIn()) return CareMasterDB.familyVitals;
  const today = getTodayDateStr(), num = CareModel.toNum, rows = [];
  for (let i = 0; i < 24; i++) {
    const h = String(i).padStart(2, "0"), r = (CareMasterDB.hourlyRecords || {})[h];
    if (!r) continue;
    const v = r.vitals || {}, g = r.glucose || {};
    const bp = String(v.bp || "").split("/");
    const vit = { at: `${today}T${v.execTime || h + ":00"}:00`, bt: num(v.bt), hr: num(v.hr), rr: num(v.rr), spo2: num(v.spo2), sbp: num(bp[0]), dbp: num(bp[1]) };
    if (["bt", "hr", "rr", "spo2", "sbp", "dbp"].some(k => vit[k] != null)) rows.push(vit);
    if (num(g.sugar) != null) rows.push({ at: `${today}T${g.execTime || h + ":00"}:00`, glucose: num(g.sugar) });
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

// 某一天的每日數值（生命徵象平均、進出量加總）
//   登入：從資料庫的量測、進出量算；示範：CareModel 的每日資料
function familyDay(ds) {
  if (!familyLoggedIn()) return CareModel.dayStats(ds);
  const out = {};
  const rows = CareMasterDB.familyVitals.filter(r => CareModel.ymd(new Date(r.at)) === ds);
  const map = { bt: "bt", pulse: "hr", resp: "rr", spo2: "spo2", bpSystolic: "sbp", bpDiastolic: "dbp", sugar: "glucose" };
  Object.keys(map).forEach(k => {
    const a = rows.map(r => r[map[k]]).filter(v => v != null).map(Number);
    out[k] = a.length ? CareModel.dailyValue(k, a) : null;
  });
  CareModel.IO_KEYS.forEach(k => { out[k] = null; });
  (CareMasterDB.familyIo || []).filter(r => CareModel.ymd(new Date(r.at)) === ds).forEach(r => {
    const f = CareModel.ioField(r.kind);
    if (f) out[f] = (out[f] || 0) + r.ml;
  });
  return out;
}

// 數字照小數位數顯示
const fFmt = (v, dp) => v == null ? "—" : Number(v).toFixed(dp);
// 量測時間的說法：今天 14:05／12/08 22:05
function fWhen(at) {
  const d = new Date(at);
  if (isNaN(d)) return "";
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return CareModel.ymd(d) === getTodayDateStr() ? `今天 ${hm}` : `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, "0")} ${hm}`;
}
// 和參考範圍比：正常／偏高／偏低
function fLevel(v, lo, hi) {
  if (v == null || isNaN(v)) return null;
  return v < lo ? "low" : v > hi ? "high" : "ok";
}
const LEVEL_STYLE = {
  ok: ["正常範圍", "bg-emerald-50 text-emerald-700 border-emerald-200"],
  high: ["偏高", "bg-red-50 text-red-600 border-red-200"],
  low: ["偏低", "bg-amber-50 text-amber-700 border-amber-200"]
};

// 最新量測的六格（點一格，下面的趨勢圖就換成那一項）
function renderLatestTiles() {
  const rows = familyVitalRows();
  const lastOf = k => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i][k] != null) return rows[i]; return null; };
  document.getElementById("latestTiles").innerHTML = FAMILY_METRICS.map(m => {
    let value, level, when;
    if (m.key === "bp") {
      const r = lastOf("sbp");
      value = r ? `${fFmt(r.sbp, 0)}/${fFmt(r.dbp, 0)}` : "—";
      const a = r && fLevel(Number(r.sbp), m.lo, m.hi), b = r && r.dbp != null && fLevel(Number(r.dbp), m.loD, m.hiD);
      level = !r ? null : (a === "high" || b === "high") ? "high" : (a === "low" || b === "low") ? "low" : "ok";
      when = r && fWhen(r.at);
    } else {
      const r = lastOf(m.key);
      value = r ? fFmt(r[m.key], m.dp) : "—";
      level = r && fLevel(Number(r[m.key]), m.lo, m.hi);
      when = r && fWhen(r.at);
    }
    const [lvText, lvCls] = LEVEL_STYLE[level] || ["還沒有紀錄", "bg-walnut-50 text-walnut-400 border-walnut-200"];
    return `
      <button type="button" onclick="selectFamilyMetric('${m.key}')" class="text-left rounded-2xl border border-walnut-100 bg-walnut-50/50 hover:border-walnut-300 p-3.5 transition-colors">
        <p class="flex items-center gap-1.5 text-sm font-bold text-walnut-600">${UiIcon.html(m.icon, "w-4 h-4")}${m.label}</p>
        <p class="mt-1 font-mono font-extrabold text-2xl whitespace-nowrap" style="color:${level ? m.color : "#A08E76"}">${value}<span class="text-xs font-sans font-semibold text-walnut-400 ml-1">${m.unit}</span></p>
        <div class="mt-1.5 flex flex-wrap items-center justify-between gap-1">
          <span class="text-xs font-bold px-2 py-0.5 rounded-full border ${lvCls}">${lvText}</span>
          <span class="text-xs text-walnut-400 whitespace-nowrap">${when || ""}</span>
        </div>
      </button>`;
  }).join("");
  const last = rows.length ? rows[rows.length - 1] : null;
  document.getElementById("lastMeasuredText").textContent = last ? `最後一次量測：${fWhen(last.at)}` : "最近還沒有量測紀錄";
}

// 今天攝取／排出的總量和明細
function renderTodayIo() {
  const d = familyDay(getTodayDateStr());
  const box = (title, items, cls, numCls) => {
    const total = items.reduce((s, [k]) => s + (d[k] || 0), 0);
    const parts = items.filter(([k]) => d[k]).map(([k, n]) => `${n} ${Math.round(d[k])}`).join("・");
    return `
      <div class="rounded-2xl border p-3.5 ${cls}">
        <p class="text-sm font-bold flex items-center gap-1.5">${title}</p>
        <p class="mt-1 font-mono font-extrabold text-2xl ${numCls}">${Math.round(total)}<span class="text-xs font-sans font-semibold ml-1 opacity-70">c.c.</span></p>
        <p class="text-xs mt-1 opacity-80">${parts || "今天還沒有紀錄"}</p>
      </div>`;
  };
  document.getElementById("todayIo").innerHTML =
    box(`${UiIcon.html('droplet', 'w-4 h-4')} 攝取`, IO_IN, "bg-sky-50 border-sky-100 text-sky-800", "text-sky-700") +
    box(`${UiIcon.html('toilet', 'w-4 h-4')} 排出`, IO_OUT, "bg-amber-50 border-amber-100 text-amber-800", "text-amber-700");
}

// 點了某一格或某個按鈕 → 趨勢圖換成那一項
function selectFamilyMetric(key) {
  familyMetric = key;
  renderTrend();
  const el = document.getElementById("trendChart");
  if (el && el.getBoundingClientRect().top > window.innerHeight) el.scrollIntoView({ behavior: "smooth", block: "center" });
}

// 趨勢圖：選的那一項每天平均，加上參考範圍虛線；下面是每天進出量
function renderTrend() {
  if (!familyRange || !window.Chart) return;
  const m = FAMILY_METRICS.find(x => x.key === familyMetric) || FAMILY_METRICS[0];
  document.getElementById("metricTabs").innerHTML = FAMILY_METRICS.map(x => `
    <button type="button" onclick="selectFamilyMetric('${x.key}')" class="px-3 py-1.5 rounded-full text-sm font-bold border transition-colors ${x.key === m.key ? "bg-walnut-800 text-white border-walnut-800" : "bg-white text-walnut-600 border-walnut-200 hover:border-walnut-400"} inline-flex items-center gap-1">${UiIcon.html(x.icon, "w-4 h-4")}${x.label}</button>`).join("");
  const today = getTodayDateStr();
  const days = CareModel.range(familyRange.start, familyRange.end).map(d => Object.assign(d, familyDay(d.date)));
  const labels = days.map(d => d.date === today ? "今天" : d.label);
  const hasAny = days.some(d => d[m.day] != null);
  document.getElementById("trendNote").textContent = hasAny
    ? `每天的平均值・虛線之間是一般參考範圍（${m.key === "bp" ? `收縮壓 ${m.lo}–${m.hi}、舒張壓 ${m.loD}–${m.hiD}` : `${m.lo}–${m.hi}`} ${m.unit}）`
    : "這段期間沒有這一項的紀錄";

  familyCharts.splice(0).forEach(c => { try { c.destroy(); } catch (e) {} });
  const tick = { font: { size: chartFont(11) } };
  const line = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color, tension: 0.3, spanGaps: true, pointRadius: days.length > 31 ? 0 : 3, borderWidth: 2.5 });
  const guide = (v, color) => ({ label: "", data: days.map(() => v), borderColor: color, borderDash: [5, 5], borderWidth: 1, pointRadius: 0, fill: false });
  const datasets = m.key === "bp"
    ? [line("收縮壓", days.map(d => d[m.day]), m.color), line("舒張壓", days.map(d => d[m.dayD]), m.colorD),
       guide(m.hi, "#E5C4DC"), guide(m.lo, "#E5C4DC"), guide(m.hiD, "#EDE8E1"), guide(m.loD, "#EDE8E1")]
    : [line(m.label, days.map(d => d[m.day]), m.color), guide(m.hi, "#DAD1C4"), guide(m.lo, "#DAD1C4")];
  familyCharts.push(new Chart(document.getElementById("trendChart"), {
    type: "line",
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: m.key === "bp", labels: { filter: i => !!i.text, boxWidth: 10, font: { size: chartFont(11) } } },
        tooltip: { filter: i => !!i.dataset.label }
      },
      scales: { x: { grid: { display: false }, ticks: Object.assign({ maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, tick) }, y: { ticks: tick, grid: { color: "#F5F2EE" } } }
    }
  }));

  const sum = (d, items) => { const v = items.reduce((s, [k]) => s + (d[k] || 0), 0); return v || null; };
  familyCharts.push(new Chart(document.getElementById("ioChart"), {
    type: "bar",
    data: { labels, datasets: [
      { label: "攝取", data: days.map(d => sum(d, IO_IN)), backgroundColor: "#7FB2DA", borderRadius: 5, maxBarThickness: 22 },
      { label: "排出", data: days.map(d => sum(d, IO_OUT)), backgroundColor: "#F3C77A", borderRadius: 5, maxBarThickness: 22 }
    ] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: chartFont(11) } } } },
      scales: { x: { grid: { display: false }, ticks: Object.assign({ maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, tick) }, y: { beginAtZero: true, ticks: tick, grid: { color: "#F5F2EE" } } }
    }
  }));
}

// 整頁畫一次（打開時、資料更新時）
function renderFamilyView() {
  document.getElementById("patientNameLabel").innerText = (CareMasterDB.patient || {}).name || "";
  const now = new Date(), week = ["日", "一", "二", "三", "四", "五", "六"];
  document.getElementById("dateLabel").innerText = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日（${week[now.getDay()]}）`;
  renderLatestTiles();
  renderTodayIo();
  if (!window.__familyPicker) window.__familyPicker = CareModel.rangePicker("familyRangePicker", {
    presets: ["7", "30", "90"], value: "7", tone: "plum", arrows: false,
    onChange: r => { familyRange = r; renderTrend(); }
  });
  else renderTrend();
}

document.addEventListener("DOMContentLoaded", renderFamilyView);
