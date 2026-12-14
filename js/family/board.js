/* 家屬端｜家屬看板
 *
 * 只給家屬看病人的數據：今天好不好（一句話）、最新量測＋7 天小走勢、今天吃喝與排出、
 * 這 7 天有幾次超出範圍、最近幾天到三個月的變化圖。看不到護理紀錄的文字。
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
  ok: ["正常", "bg-emerald-50 text-emerald-700 border-emerald-200"],
  high: ["偏高", "bg-red-50 text-red-600 border-red-200"],
  low: ["偏低", "bg-amber-50 text-amber-700 border-amber-200"]
};
const DAY_MS = 86400000;
// 每一項最近一次的量測：{ m, value, level, at }
function latestByMetric() {
  const rows = familyVitalRows();
  const lastOf = k => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i][k] != null) return rows[i]; return null; };
  return FAMILY_METRICS.map(m => {
    const r = lastOf(m.key === "bp" ? "sbp" : m.key);
    if (!r) return { m, value: "—", level: null, at: null };
    if (m.key === "bp") {
      const a = fLevel(Number(r.sbp), m.lo, m.hi), b = r.dbp != null ? fLevel(Number(r.dbp), m.loD, m.hiD) : "ok";
      return { m, value: `${fFmt(r.sbp, 0)}/${fFmt(r.dbp, 0)}`, level: (a === "high" || b === "high") ? "high" : (a === "low" || b === "low") ? "low" : "ok", at: r.at };
    }
    return { m, value: fFmt(r[m.key], m.dp), level: fLevel(Number(r[m.key]), m.lo, m.hi), at: r.at };
  });
}
// 最近 7 天（含今天）每天的平均
function last7Days() {
  const end = new Date(), start = new Date(end.getTime() - 6 * DAY_MS);
  return CareModel.range(CareModel.ymd(start), CareModel.ymd(end)).map(d => Object.assign(d, familyDay(d.date)));
}
// 小走勢線（SVG）：點太少就不畫
function sparkSvg(vals, color, lo, hi) {
  const pts = vals.map((v, i) => [i, v]).filter(p => p[1] != null);
  if (pts.length < 2) return `<div class="spark flex items-end text-xs text-walnut-300">7 天內資料不足，還畫不出走勢</div>`;
  const ys = pts.map(p => p[1]).concat([lo, hi]);
  const min = Math.min(...ys), max = Math.max(...ys), span = (max - min) || 1, W = 100, H = 30, n = vals.length - 1 || 1;
  const x = i => (i / n) * W, y = v => H - 2 - ((v - min) / span) * (H - 4);
  const d = pts.map((p, k) => `${k ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <rect x="0" y="${y(hi).toFixed(1)}" width="${W}" height="${Math.max(0, y(lo) - y(hi)).toFixed(1)}" fill="#10B981" opacity="0.07"></rect>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>
    <circle cx="${x(last[0]).toFixed(1)}" cy="${y(last[1]).toFixed(1)}" r="2.2" fill="${color}"></circle></svg>`;
}

// 最新量測的六格（點一格，下面的趨勢圖就換成那一項）
function renderLatestTiles() {
  const days = last7Days();
  document.getElementById("latestTiles").innerHTML = latestByMetric().map(({ m, value, level, at }) => {
    const [lvText, lvCls] = LEVEL_STYLE[level] || ["還沒有紀錄", "bg-walnut-50 text-walnut-400 border-walnut-200"];
    const tone = level === "high" ? "is-alert" : level === "low" ? "is-low" : "";
    return `
      <button type="button" onclick="selectFamilyMetric('${m.key}')" class="vital-tile ${tone}">
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 text-sm font-bold text-walnut-700"><span class="vital-ico" style="background:${m.color}14;color:${m.color}">${UiIcon.html(m.icon, "w-[18px] h-[18px]")}</span>${m.label}</span>
          <span class="text-xs font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${lvCls}">${lvText}</span>
        </div>
        <p class="mt-2 font-mono font-extrabold text-2xl sm:text-3xl whitespace-nowrap" style="color:${level ? m.color : "#A08E76"}">${value}<span class="text-xs font-sans font-semibold text-walnut-400 ml-1">${m.unit}</span></p>
        ${sparkSvg(days.map(d => d[m.day]), m.color, m.lo, m.hi)}
        <p class="text-xs text-walnut-400 mt-1">${at ? "量測：" + fWhen(at) : "　"}</p>
      </button>`;
  }).join("");
}

// 上方大卡片：一句話說今天的狀況＋最後更新、今天攝取、下一次返診
function renderHero() {
  const rows = familyVitalRows(), last = rows.length ? rows[rows.length - 1] : null;
  const recent = last && (Date.now() - new Date(last.at).getTime()) < DAY_MS;
  const flagged = latestByMetric().filter(x => x.level && x.level !== "ok" && x.at && (Date.now() - new Date(x.at).getTime()) < DAY_MS);
  const line = document.getElementById("statusLine");
  if (!recent) line.innerHTML = `${UiIcon.html("clock", "w-5 h-5 flex-shrink-0 mt-0.5")}<span>最近 24 小時還沒有新的量測，護理師量完會自動更新</span>`;
  else if (!flagged.length) line.innerHTML = `${UiIcon.html("smile", "w-5 h-5 flex-shrink-0 mt-0.5")}<span>最近一次的量測都在一般參考範圍內，狀況穩定</span>`;
  else line.innerHTML = `${UiIcon.html("info", "w-5 h-5 flex-shrink-0 mt-0.5")}<span>${flagged.map(x => `${x.m.label}${LEVEL_STYLE[x.level][0]}`).join("、")}，護理師會持續觀察；有疑問可以直接問護理師</span>`;

  const io = familyDay(getTodayDateStr());
  const intake = IO_IN.reduce((t, [k]) => t + (io[k] || 0), 0);
  const p = CareMasterDB.patient || {}, cp = (window.Cloud && Cloud.patient) || {};
  const nv = p.nextVisitAt || cp.next_visit_at, nvd = nv ? new Date(nv) : null;
  const week = ["日", "一", "二", "三", "四", "五", "六"];
  const ago = last ? (() => { const m = Math.round((Date.now() - new Date(last.at).getTime()) / 60000); return m < 60 ? `${Math.max(m, 1)} 分鐘前` : m < 1440 ? `${Math.round(m / 60)} 小時前` : fWhen(last.at); })() : "還沒有";
  const stat = (icon, label, value) => `<div class="hero-stat flex sm:block items-center justify-between gap-3"><p class="text-xs text-white/75 flex items-center gap-1 whitespace-nowrap">${UiIcon.html(icon, "w-3.5 h-3.5")}${label}</p><p class="text-lg sm:text-xl font-bold sm:mt-0.5 whitespace-nowrap">${value}</p></div>`;
  document.getElementById("heroStats").innerHTML =
    stat("refresh-cw", "最後更新", ago) +
    stat("glass-water", "今天攝取", `${Math.round(intake)} <span class="text-sm font-semibold">c.c.</span>`) +
    stat("calendar-heart", "下一次返診", nvd && !isNaN(nvd) ? `${nvd.getMonth() + 1}/${nvd.getDate()}（${week[nvd.getDay()]}）` : "還沒排定");
}

// 今天攝取／排出：總量、每一類的長條
function renderTodayIo() {
  const d = familyDay(getTodayDateStr());
  const IN_COLORS = ["#7FB2DA", "#C7A27A", "#B79AD6"], OUT_COLORS = ["#F3C77A", "#C9A27E", "#E8A0A0"];
  const tin = IO_IN.reduce((s, [k]) => s + (d[k] || 0), 0), tout = IO_OUT.reduce((s, [k]) => s + (d[k] || 0), 0);
  const max = Math.max(tin, tout, 1);
  const block = (title, icon, items, colors, total, numCls) => {
    const bar = items.map(([k], i) => d[k] ? `<span style="width:${(d[k] / max * 100).toFixed(1)}%;background:${colors[i]}"></span>` : "").join("");
    const legend = items.map(([k, n], i) => `<span class="inline-flex items-center gap-1"><span class="w-2.5 h-2.5 rounded-full" style="background:${colors[i]}"></span>${n} <b class="font-mono">${Math.round(d[k] || 0)}</b></span>`).join("");
    return `<div>
      <div class="flex items-baseline justify-between"><span class="text-sm font-bold text-walnut-700 flex items-center gap-1.5">${UiIcon.html(icon, "w-4 h-4")}${title}</span>
        <span class="font-mono font-extrabold text-2xl ${numCls}">${Math.round(total)}<span class="text-xs font-sans font-semibold text-walnut-400 ml-1">c.c.</span></span></div>
      <div class="io-bar mt-2">${bar}</div>
      <div class="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-walnut-500">${legend}</div></div>`;
  };
  const diff = Math.round(tin - tout);
  document.getElementById("todayIo").innerHTML = (tin || tout)
    ? block("攝取（喝水、牛奶、點滴）", "droplet", IO_IN, IN_COLORS, tin, "text-honey-700") +
      block("排出（尿、大便、引流）", "toilet", IO_OUT, OUT_COLORS, tout, "text-amber-700") +
      `<p class="text-xs text-walnut-500 bg-walnut-50 rounded-xl px-3 py-2">攝取比排出${diff >= 0 ? "多" : "少"} <b class="font-mono">${Math.abs(diff)}</b> c.c.（一天還沒結束，數字會隨時更新）</p>`
    : `<p class="text-sm text-walnut-400 py-6 text-center">今天還沒有吃喝與排出的紀錄</p>`;
}

// 這 7 天：每一項量了幾次、有幾次超出參考範圍
function renderWeekSummary() {
  const since = Date.now() - 7 * DAY_MS;
  const rows = familyVitalRows().filter(r => new Date(r.at).getTime() >= since);
  const html = FAMILY_METRICS.map(m => {
    const vals = m.key === "bp" ? rows.filter(r => r.sbp != null) : rows.filter(r => r[m.key] != null);
    if (!vals.length) return `<div class="flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-walnut-50/60"><span class="text-sm text-walnut-600 flex items-center gap-2">${UiIcon.html(m.icon, "w-4 h-4")}${m.label}</span><span class="text-xs text-walnut-400">這 7 天沒有量</span></div>`;
    let hi = 0, lo = 0;
    vals.forEach(r => {
      const lv = m.key === "bp" ? [fLevel(Number(r.sbp), m.lo, m.hi), r.dbp != null ? fLevel(Number(r.dbp), m.loD, m.hiD) : "ok"] : [fLevel(Number(r[m.key]), m.lo, m.hi)];
      if (lv.includes("high")) hi++; else if (lv.includes("low")) lo++;
    });
    const ok = !hi && !lo;
    const msg = ok ? `量了 ${vals.length} 次，都在範圍內` : [hi ? `${hi} 次偏高` : "", lo ? `${lo} 次偏低` : ""].filter(Boolean).join("、") + `（共 ${vals.length} 次）`;
    return `<button type="button" onclick="selectFamilyMetric('${m.key}')" class="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left ${ok ? "bg-emerald-50/60 hover:bg-emerald-50" : "bg-amber-50/70 hover:bg-amber-50"}">
      <span class="text-sm font-semibold text-walnut-700 flex items-center gap-2">${UiIcon.html(m.icon, "w-4 h-4")}${m.label}</span>
      <span class="text-xs font-bold ${ok ? "text-emerald-700" : "text-amber-700"} flex items-center gap-1">${UiIcon.html(ok ? "check-circle-2" : "alert-circle", "w-3.5 h-3.5")}${msg}</span></button>`;
  }).join("");
  document.getElementById("weekSummary").innerHTML = html;
}

// 點了某一格或某個按鈕 → 趨勢圖換成那一項
function selectFamilyMetric(key) {
  familyMetric = key;
  renderTrend();
  const el = document.getElementById("trendCard");
  if (el && el.getBoundingClientRect().top > window.innerHeight * 0.6) el.scrollIntoView({ behavior: "smooth", block: "start" });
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
  renderHero();
  renderLatestTiles();
  renderTodayIo();
  renderWeekSummary();
  const lo = document.getElementById("familyLogout");
  if (lo && window.Cloud && Cloud.me) { lo.classList.remove("hidden"); lo.classList.add("inline-flex"); }
  if (window.lucide) lucide.createIcons();
  if (!window.__familyPicker) window.__familyPicker = CareModel.rangePicker("familyRangePicker", {
    presets: ["7", "30", "90"], value: "7", tone: "plum", arrows: false,
    onChange: r => { familyRange = r; renderTrend(); }
  });
  else renderTrend();
}

document.addEventListener("DOMContentLoaded", renderFamilyView);
