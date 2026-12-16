/* 培雅端｜總覽的「生命徵象」（含每日進出量）
 *
 * 可選任何時間區間、可往前往後翻。上方六格是今日最新值或區間平均，
 * 主圖畫體溫／心率／呼吸，下面三張小圖分別是血糖＆胰島素、血氧、舒張壓，右邊是 Intake／Output／Total 表。
 */

// 時間區間用共用的區間選擇器（今日／7 天／30 天／3 個月／半年／自訂，可往前往後翻）
//   「今日」看每小時的實際量測；其他區間每天一個點（當天平均，和護理師頁圖表同一份每日數值）
let ovRangeSel = null;
const ovCharts = [];
const ovNum = (v) => CareModel.toNum(v);

// 回傳區間資料：labels、各項數值、每日體液平衡列
function getOverviewSeries() {
  const r = ovRangeSel;
  const today = getTodayDateStr();
  if (r.key === "day" && r.end === today) {
    const labels = [], bt = [], hr = [], rr = [], spo2 = [], sys = [], dia = [], sugar = [], insulin = [];
    for (let i = 0; i < 24; i++) {
      const h = String(i).padStart(2, "0");
      const rec = CareMasterDB.hourlyRecords[h];
      if (!rec) continue;
      const v = rec.vitals || {};
      const g = rec.glucose || {};
      if (![v.bt, v.hr, v.rr, v.spo2, v.bp, g.sugar].some(x => x != null && String(x).trim() !== "")) continue;
      labels.push(`${h}:00`);
      const bp = String(v.bp || "").split("/");
      bt.push(ovNum(v.bt)); hr.push(ovNum(v.hr)); rr.push(ovNum(v.rr)); spo2.push(ovNum(v.spo2));
      sys.push(ovNum(bp[0])); dia.push(ovNum(bp[1])); sugar.push(ovNum(g.sugar)); insulin.push(ovNum(g.insulin));
    }
    const t = CareModel.dayStats(today);
    const io = CareModel.hasIO(t) ? [{ date: "今天", intake: CareModel.intakeOf(t), output: CareModel.outputOf(t), total: CareModel.intakeOf(t) - CareModel.outputOf(t) }] : [];
    return { labels, bt, hr, rr, spo2, sys, dia, sugar, insulin, io, hourly: true };
  }
  const days = CareModel.range(r.start, r.end);
  const col = k => days.map(d => d[k]);
  const io = days.filter(CareModel.hasIO).map(d => ({ date: d.date === today ? "今天" : d.label, intake: CareModel.intakeOf(d), output: CareModel.outputOf(d), total: CareModel.intakeOf(d) - CareModel.outputOf(d) })).reverse();
  return { labels: days.map(d => d.label), bt: col("bt"), hr: col("pulse"), rr: col("resp"), spo2: col("spo2"), sys: col("bpSystolic"), dia: col("bpDiastolic"),
    sugar: col("sugar"), insulin: col("insulin"), io, hourly: false };
}

// 總覽頁的生命徵象數字和圖表
function renderOverviewVitals() {
  if (!ovRangeSel) {
    if (!window.__ovPicker) window.__ovPicker = CareModel.rangePicker("ovRangePicker", {
      presets: ["day", "7", "30", "90", "180", "custom"], value: "7", tone: "plum",
      onChange: r => { ovRangeSel = r; renderOverviewVitals(); }
    });
    return;
  }
  const d = getOverviewSeries();
  // 日模式取最後一筆、週模式取平均
  const lastOf = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
  const avgOf = (a) => { const v = a.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  const pick = d.hourly ? lastOf : avgOf;
  // 數字格式，缺值顯示破折號
  const fmt = (v, dp) => v == null ? "—" : (dp ? v.toFixed(dp) : Math.round(v));
  const tiles = [
    ["體溫", fmt(pick(d.bt), 1), "°C", "#2563EB"], ["心率", fmt(pick(d.hr)), "次/分", "#DC2626"], ["呼吸", fmt(pick(d.rr)), "次/分", "#111827"],
    ["血氧", fmt(pick(d.spo2)), "%", "#16A34A"], ["血壓", `${fmt(pick(d.sys))}/${fmt(pick(d.dia))}`, "mmHg", "#7C3AED"], ["血糖", fmt(pick(d.sugar)), "mg/dL", "#B45309"]
  ];
  const tileBox = document.getElementById("ovVitalTiles");
  if (tileBox) tileBox.innerHTML = tiles.map(([t, v, u, c]) => `
    <div class="rounded-xl border border-walnut-200 bg-walnut-50/60 px-3 py-2.5">
      <p class="text-xs font-bold text-walnut-500">${t}</p>
      <p class="text-lg font-extrabold font-mono" style="color:${c}">${v}<span class="text-xs text-walnut-400 font-semibold ml-0.5">${u}</span></p>
    </div>`).join("");
  const tn = document.getElementById("ovTileNote");
  if (tn) tn.textContent = d.hourly ? "下方數值為今日最新一筆" : "下方數值為這段期間的平均（沒有紀錄的日子不算）";
  const ct = document.getElementById("ovChartTitle");
  if (ct) ct.textContent = d.hourly ? "今日生命徵象（依實際量測時段）" : "生命徵象（每日平均）";
  const body = document.getElementById("ovIoBody");
  if (body) body.innerHTML = d.io.length ? d.io.map(r => `
    <tr class="border-t border-walnut-100">
      <td class="text-left py-2 px-3 text-walnut-700">${escHtml(r.date)}</td>
      <td class="py-2 px-3 text-honey-700">${Math.round(r.intake)}</td>
      <td class="py-2 px-3 text-amber-700">${Math.round(r.output)}</td>
      <td class="py-2 px-3 font-bold ${r.total < 0 ? "text-red-600" : "text-emerald-700"}">${r.total > 0 ? "+" : ""}${Math.round(r.total)}</td>
    </tr>`).join("") : `<tr><td colspan="4" class="text-center text-walnut-400 py-4">此區間沒有紀錄</td></tr>`;

  ovCharts.splice(0).forEach(c => { try { c.destroy(); } catch (e) {} });
  const cv = document.getElementById("ovVitalsChart");
  if (!cv || !window.Chart) return;
  // 圖表一條線的設定
  const ds = (label, data, color, axis, dash) => ({ label, data, borderColor: color, backgroundColor: color, tension: 0.3, spanGaps: true, pointRadius: d.labels.length > 31 ? 0 : 2.5, borderWidth: 2, yAxisID: axis, borderDash: dash || [] });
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
