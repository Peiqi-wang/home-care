/* 培雅端｜總覽的「生命徵象與體液平衡」
 *
 * 可切「今日／一週」、可往前往後翻。上方六格是最新值或週平均，
 * 主圖畫體溫／心率／呼吸，下面三張小圖分別是血糖＆胰島素、血氧、舒張壓，右邊是 Intake／Output／Total 表。
 */

/* ==================================================================
   0914 會議：總覽「生命徵象與體液平衡」— 今日（每小時）／一週（每日），可往前後切換
   今日：讀今天 hourlyRecords 的實際紀錄；一週：讀 chartData.history30d 與 monthlyTable（最後一筆＝今天）
   ================================================================== */
let ovRange = "week";
let ovOffset = 0;            // 今日：往前幾天（只有今天有每小時資料）；一週：往前幾週
const ovCharts = [];
// 小工具：日期顯示、日期字串、轉數字
const ovFmt = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
const ovIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ovNum = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.\-]/g, "")); return isNaN(n) ? null : n; };

// 切換「日／週」，回到最新
function setOverviewRange(r) { ovRange = r; ovOffset = 0; renderOverviewVitals(); }
// 往前／往後翻一段時間
function shiftOverviewRange(dir) {
  const len = (CareMasterDB.chartData.history30d.bt || []).length;
  const maxBack = ovRange === "week" ? Math.max(0, Math.ceil(len / 7) - 1) : 0;
  const next = ovOffset - dir;   // dir=-1 往前（offset 變大）
  if (next < 0) { showToast("已經是最新的資料"); return; }
  if (next > maxBack) { showToast(ovRange === "day" ? "每小時明細只保留今天，請切換到「一週」查看過去" : "沒有更早的資料"); return; }
  ovOffset = next;
  renderOverviewVitals();
}

// 回傳區間資料：labels、各項數值、每日體液平衡列
function getOverviewSeries() {
  const today = new Date();
  if (ovRange === "day") {
    const labels = [], bt = [], hr = [], rr = [], spo2 = [], sys = [], dia = [], sugar = [], insulin = [];
    let water = 0, milk = 0, ivf = 0, u = 0, st = 0, drain = 0;
    for (let i = 0; i < 24; i++) {
      const h = String(i).padStart(2, "0");
      const r = CareMasterDB.hourlyRecords[h];
      if (!r) continue;
      water += ovNum(r.water && r.water.actual) || 0;
      milk += (ovNum(r.milk && r.milk.actual) || 0) + (ovNum(r.milk && r.milk.actualDM) || 0) + (ovNum(r.milk && r.milk.actualLowRes) || 0);
      ivf += ovNum(r.iv && r.iv.ml) || 0;
      u += ovNum(r.urine && r.urine.amount) || 0;
      if (r.drainage) {
        if (r.drainage.gastric && r.drainage.gastric.checked) drain += ovNum(r.drainage.gastric.amount) || 0;
        if (r.drainage.ptcd && r.drainage.ptcd.checked) drain += ovNum(r.drainage.ptcd.amount) || 0;
      }
      const v = r.vitals || {};
      const g = r.glucose || {};
      if (![v.bt, v.hr, v.rr, v.spo2, v.bp, g.sugar].some(x => x != null && String(x).trim() !== "")) continue;
      labels.push(`${h}:00`);
      const bp = String(v.bp || "").split("/");
      bt.push(ovNum(v.bt)); hr.push(ovNum(v.hr)); rr.push(ovNum(v.rr)); spo2.push(ovNum(v.spo2));
      sys.push(ovNum(bp[0])); dia.push(ovNum(bp[1])); sugar.push(ovNum(g.sugar)); insulin.push(ovNum(String(g.insulin || "").replace(/[^\d.]/g, "")));
    }
    const intake = water + milk + ivf, output = u + st + drain;
    return { labels, bt, hr, rr, spo2, sys, dia, sugar, insulin, rangeLabel: `${ovIso(today)}（今日）`,
      io: [{ date: ovFmt(today), intake, output, total: intake - output }] };
  }
  const h = CareMasterDB.chartData.history30d;
  const n = (h.bt || []).length;
  const end = n - ovOffset * 7, start = Math.max(0, end - 7);
  // 第幾筆對應哪一天
  const dateOf = (idx) => { const d = new Date(today); d.setDate(d.getDate() - (n - 1 - idx)); return d; };
  const labels = [];
  for (let i = start; i < end; i++) labels.push(ovFmt(dateOf(i)));
  // 只取畫面要顯示的那一段
  const sl = (a) => (a || []).slice(start, end);
  const mt = CareMasterDB.monthlyTable || [];
  const mOff = n - mt.length;   // 兩份資料都以最後一筆＝今天對齊
  const io = [];
  for (let i = start; i < end; i++) {
    const row = mt[i - mOff];
    if (!row) continue;
    const intake = (row.water || 0) + (row.milk || 0) + (row.ivf || 0);
    const output = (row.u || 0) + (row.s || 0) + (row.drain || 0);
    io.push({ date: ovFmt(dateOf(i)), intake, output, total: intake - output });
  }
  return { labels, bt: sl(h.bt), hr: sl(h.pulse), rr: sl(h.resp), spo2: sl(h.spo2), sys: sl(h.bpSystolic), dia: sl(h.bpDiastolic), sugar: sl(h.sugar), insulin: sl(h.insulin),
    rangeLabel: labels.length ? `${ovIso(dateOf(start))} ～ ${ovFmt(dateOf(end - 1))}` : "—", io: io.reverse() };
}

// 總覽頁的生命徵象數字和圖表
function renderOverviewVitals() {
  ["day", "week"].forEach(r => {
    const b = document.getElementById(`ovRange-${r}`);
    if (b) b.className = `px-3 py-1.5 rounded-lg font-bold ${r === ovRange ? "bg-plum-600 text-white" : "bg-white border border-walnut-200 text-walnut-600 hover:border-plum-300"}`;
  });
  const d = getOverviewSeries();
  const lbl = document.getElementById("ovRangeLabel");
  if (lbl) lbl.textContent = d.rangeLabel;
  // 日模式取最後一筆、週模式取平均
  const lastOf = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
  const avgOf = (a) => { const v = a.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const pick = ovRange === "day" ? lastOf : avgOf;
  // 數字格式，缺值顯示破折號
  const fmt = (v, dp) => v == null ? "—" : (dp ? v.toFixed(dp) : Math.round(v));
  const tiles = [
    ["體溫", fmt(pick(d.bt), 1), "°C", "#2563EB"], ["心率", fmt(pick(d.hr)), "次/分", "#DC2626"], ["呼吸", fmt(pick(d.rr)), "次/分", "#111827"],
    ["血氧", fmt(pick(d.spo2)), "%", "#16A34A"], ["血壓", `${fmt(pick(d.sys))}/${fmt(pick(d.dia))}`, "mmHg", "#7C3AED"], ["血糖", fmt(pick(d.sugar)), "mg/dL", "#B45309"]
  ];
  const tileBox = document.getElementById("ovVitalTiles");
  if (tileBox) tileBox.innerHTML = tiles.map(([t, v, u, c]) => `
    <div class="rounded-xl border border-walnut-200 bg-walnut-50/60 p-2.5">
      <p class="text-xs font-bold text-walnut-500">${t}</p>
      <p class="text-lg font-extrabold font-mono" style="color:${c}">${v}<span class="text-xs text-walnut-400 font-semibold ml-0.5">${u}</span></p>
    </div>`).join("");
  const tn = document.getElementById("ovTileNote");
  if (tn) tn.textContent = ovRange === "day" ? "下方數值為今日最新一筆" : "下方數值為這一週的平均";
  const ct = document.getElementById("ovChartTitle");
  if (ct) ct.textContent = ovRange === "day" ? "今日生命徵象（依實際量測時段）" : "近一週生命徵象（每日代表值）";
  const body = document.getElementById("ovIoBody");
  if (body) body.innerHTML = d.io.length ? d.io.map(r => `
    <tr class="border-b border-walnut-100">
      <td class="text-left py-1.5 text-walnut-700">${r.date}</td>
      <td class="text-honey-700">${Math.round(r.intake)}</td>
      <td class="text-amber-700">${Math.round(r.output)}</td>
      <td class="font-bold ${r.total < 0 ? "text-red-600" : "text-emerald-700"}">${r.total > 0 ? "+" : ""}${Math.round(r.total)}</td>
    </tr>`).join("") : `<tr><td colspan="4" class="text-center text-walnut-400 py-3">此區間沒有紀錄</td></tr>`;

  ovCharts.splice(0).forEach(c => { try { c.destroy(); } catch (e) {} });
  const cv = document.getElementById("ovVitalsChart");
  if (!cv || !window.Chart) return;
  // 圖表一條線的設定
  const ds = (label, data, color, axis, dash) => ({ label, data, borderColor: color, backgroundColor: color, tension: 0.3, spanGaps: true, pointRadius: 2.5, borderWidth: 2, yAxisID: axis, borderDash: dash || [] });
  const tick = { font: { size: chartFont(10) } };
  // 主圖：只畫 體溫（藍）／心率（紅）／呼吸（黑）
  ovCharts.push(new Chart(cv, {
    type: "line",
    data: { labels: d.labels, datasets: [
      ds("體溫 °C", d.bt, "#2563EB", "yBt"), ds("心率 次/分", d.hr, "#DC2626", "y"), ds("呼吸 次/分", d.rr, "#111827", "y")
    ] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: chartFont(10) } } } },
      scales: {
        x: { grid: { display: false }, ticks: tick },
        y: { position: "left", ticks: tick, suggestedMin: 10, suggestedMax: 120 },
        yBt: { position: "right", grid: { display: false }, suggestedMin: 35, suggestedMax: 39, ticks: tick }
      }
    }
  }));
  // 三張小圖：血糖＆胰島素／血氧／舒張壓
  const small = (id, datasets, scales, legend) => {
    const el = document.getElementById(id);
    if (!el) return;
    ovCharts.push(new Chart(el, {
      data: { labels: d.labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: !!legend, position: "bottom", labels: { boxWidth: 8, font: { size: chartFont(9) } } } },
        scales: Object.assign({ x: { grid: { display: false }, ticks: { font: { size: chartFont(9) }, maxRotation: 0, autoSkip: true, maxTicksLimit: 7 } } }, scales)
      }
    }));
  };
  small("ovSugarChart", [
    Object.assign(ds("血糖 mg/dL", d.sugar, "#B45309", "y"), { type: "line" }),
    { type: "bar", label: "胰島素 U", data: d.insulin || [], backgroundColor: "rgba(124,58,237,0.35)", borderRadius: 3, yAxisID: "yIns", barPercentage: 0.5 }
  ], {
    y: { position: "left", ticks: tick, suggestedMin: 80, suggestedMax: 200 },
    yIns: { position: "right", grid: { display: false }, ticks: tick, suggestedMin: 0, suggestedMax: 6 }
  }, true);
  small("ovSpo2Chart", [Object.assign(ds("血氧 %", d.spo2, "#16A34A", "y"), { type: "line" })],
    { y: { ticks: tick, suggestedMin: 90, suggestedMax: 100 } });
  small("ovDiaChart", [Object.assign(ds("舒張壓", d.dia, "#7C3AED", "y"), { type: "line" })],
    { y: { ticks: tick, suggestedMin: 50, suggestedMax: 100 } });
}
